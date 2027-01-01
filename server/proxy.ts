import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import type express from 'express';
import type { PortalServerConfig } from './env';
import {
  normalizeOptionalSiteCode,
  resolveSiteHostKey,
  resolveTrustedRequestMeta,
} from './host';

/**
 * 受控同源代理中间件（Scoped Portal Proxy）：
 * 1. 严格实施方法 × 路径最小白名单：GET/HEAD 仅放行 /portal/**、/public/ext/i18n/**、/storage/local/download，
 *    POST 仅放行 /portal/leads 且强制 64KB 请求体上限（超限 413）；
 * 2. 显式拒止 /admin/**、/app/**、/open/** 等非门户路径（直接返回 404，绝不透传上游亦不落入 SSR）；
 * 3. 转发前强制剥离入站 X-Portal-Host、satoken-admin、satoken-app、X-Tenant-Id、Authorization、Cookie，
 *    并按 host:/site: 互斥规则重写站点标识头与可信 X-Forwarded-For；
 * 4. 响应回传采用 Node 原生流式管道零缓冲透传，并对 /storage/local/download 放宽流式超时至 60s，
 *    避免 256MB 堆上限容器并发下载 50MB 公开资料发生 OOM。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const LEAD_POST_MAX_BYTES = 64 * 1024;
const LOCAL_DOWNLOAD_STREAM_TIMEOUT_MS = 60_000;

const ALLOWED_PASS_THROUGH_REQUEST_HEADERS = [
  'accept',
  'accept-language',
  'content-type',
  'if-none-match',
  'x-locale',
  'x-trace-id',
  'user-agent',
] as const;

const ALLOWED_PASS_THROUGH_RESPONSE_HEADERS = [
  'content-type',
  'content-disposition',
  'content-length',
  'cache-control',
  'etag',
  'vary',
  'retry-after',
  'x-i18n-locale',
  'x-trace-id',
] as const;

type ProxyDecision =
  | { readonly action: 'pass-through' }
  | {
      readonly action: 'proxy';
      readonly isLeadPost: boolean;
      readonly isLocalStorageDownload: boolean;
    }
  | { readonly action: 'reject'; readonly status: 404 | 405; readonly allow?: string };

function classifyProxyRequest(method: string, pathname: string): ProxyDecision {
  const upperMethod = method.toUpperCase();
  const isReadMethod = upperMethod === 'GET' || upperMethod === 'HEAD';

  // 显式封堵非门户后端域前缀，严禁落入代理或 SSR
  if (
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname === '/app' ||
    pathname.startsWith('/app/') ||
    pathname === '/open' ||
    pathname.startsWith('/open/') ||
    pathname === '/actuator' ||
    pathname.startsWith('/actuator/') ||
    pathname.startsWith('/public/ext/screen/') ||
    pathname.startsWith('/public/ext/pay/') ||
    pathname.startsWith('/public/ext/desktop/') ||
    pathname.startsWith('/public/ext/file/')
  ) {
    return { action: 'reject', status: 404 };
  }

  // 1. POST /portal/leads（唯一允许的写端点）
  if (pathname === '/portal/leads') {
    if (upperMethod === 'POST') {
      return { action: 'proxy', isLeadPost: true, isLocalStorageDownload: false };
    }
    return { action: 'reject', status: 405, allow: 'POST' };
  }

  // 2. 公开只读白名单前缀：/portal/**、/public/ext/i18n/**、/storage/local/download
  const isPublicPortalRead = pathname.startsWith('/portal/');
  const isPublicI18nRead = pathname.startsWith('/public/ext/i18n/');
  const isLocalStorageDownload = pathname === '/storage/local/download';

  if (isPublicPortalRead || isPublicI18nRead || isLocalStorageDownload) {
    if (isReadMethod) {
      return { action: 'proxy', isLeadPost: false, isLocalStorageDownload };
    }
    return { action: 'reject', status: 405, allow: 'GET, HEAD' };
  }

  return { action: 'pass-through' };
}

class PayloadTooLargeError extends Error {
  constructor() {
    super('Request body exceeds 64KB limit');
  }
}

async function readBoundedBody(req: express.Request, maxBytes: number): Promise<Buffer> {
  const declaredLength = req.headers['content-length'];
  if (declaredLength !== undefined) {
    const parsed = Number(declaredLength);
    if (Number.isFinite(parsed) && parsed > maxBytes) {
      throw new PayloadTooLargeError();
    }
  }

  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      req.pause();
      reject(err);
    };

    req.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        fail(new PayloadTooLargeError());
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks, totalBytes));
    });

    req.on('error', (err) => fail(err));
    req.on('aborted', () => fail(new Error('Request aborted')));
  });
}

function firstString(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return undefined;
}

/**
 * 创建 Scoped Portal Proxy 中间件。
 */
export function createScopedPortalProxyMiddleware(config: PortalServerConfig): express.RequestHandler {
  return async (req, res, next) => {
    const parsedUrl = new URL(req.originalUrl, 'http://portal.local');
    const decision = classifyProxyRequest(req.method, parsedUrl.pathname);

    if (decision.action === 'pass-through') {
      next();
      return;
    }

    if (decision.action === 'reject') {
      res.setHeader('Cache-Control', 'private, no-store');
      if (decision.allow) {
        res.setHeader('Allow', decision.allow);
      }
      res
        .status(decision.status)
        .type('text/plain; charset=utf-8')
        .send(decision.status === 405 ? 'Method Not Allowed' : 'Not Found');
      return;
    }

    // 1. 留资 POST 先做 64KB 严格请求体限长校验
    let requestBody: Buffer | undefined;
    if (decision.isLeadPost) {
      try {
        requestBody = await readBoundedBody(req, LEAD_POST_MAX_BYTES);
      } catch (err) {
        if (err instanceof PayloadTooLargeError) {
          res.setHeader('Cache-Control', 'private, no-store');
          res.status(413).type('text/plain; charset=utf-8').send('Payload Too Large');
          return;
        }
        next(err);
        return;
      }
    }

    // 2. 构建净化后的上游请求头（全量剥离入站伪造 X-Portal-Host、satoken-*、X-Tenant-Id、Authorization 与 Cookie）
    const trustedMeta = resolveTrustedRequestMeta(req);
    const rawSiteCode =
      firstString(req.headers['x-portal-site-code']) ?? parsedUrl.searchParams.get('siteCode') ?? undefined;
    const validSiteCode = normalizeOptionalSiteCode(rawSiteCode);
    const hostResolution = resolveSiteHostKey({
      siteCode: validSiteCode,
      incomingHost: trustedMeta.incomingHost,
    });

    const upstreamHeaders = new Headers();
    for (const headerName of ALLOWED_PASS_THROUGH_REQUEST_HEADERS) {
      const value = firstString(req.headers[headerName]);
      if (value !== undefined && value !== '') {
        upstreamHeaders.set(headerName, value);
      }
    }

    // 遵循 Site Host Key 二选一互斥规则注入上游站点标识头
    if (hostResolution.mode === 'site') {
      upstreamHeaders.set('X-Portal-Site-Code', hostResolution.siteCode);
    } else if (hostResolution.portalHost) {
      upstreamHeaders.set('X-Portal-Host', hostResolution.portalHost);
    }

    if (trustedMeta.forwardedFor) {
      upstreamHeaders.set('X-Forwarded-For', trustedMeta.forwardedFor);
    }
    if (trustedMeta.clientIp) {
      upstreamHeaders.set('X-Real-IP', trustedMeta.clientIp);
    }
    upstreamHeaders.set('X-Forwarded-Proto', trustedMeta.incomingProto);

    // 3. 发往后端受控上游（按端点匹配超时并采用 Node 原生流式管道零缓冲透传）
    const upstreamUrl = `${config.apiUpstream}${parsedUrl.pathname}${parsedUrl.search}`;
    const timeoutMs = decision.isLocalStorageDownload
      ? Math.max(config.upstreamTimeoutMs, LOCAL_DOWNLOAD_STREAM_TIMEOUT_MS)
      : config.upstreamTimeoutMs;
    const abortController = new AbortController();
    let timedOut = false;
    const timeoutTimer = setTimeout(() => {
      timedOut = true;
      abortController.abort();
    }, timeoutMs);

    const handleClientClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on('close', handleClientClose);

    try {
      const upstreamRes = await fetch(upstreamUrl, {
        method: req.method.toUpperCase(),
        headers: upstreamHeaders,
        body: requestBody ? new Uint8Array(requestBody) : undefined,
        redirect: 'manual',
        signal: abortController.signal,
      });

      res.status(upstreamRes.status);
      for (const headerName of ALLOWED_PASS_THROUGH_RESPONSE_HEADERS) {
        const value = upstreamRes.headers.get(headerName);
        if (value !== null) {
          res.setHeader(headerName, value);
        }
      }
      if (decision.isLeadPost) {
        res.setHeader('Cache-Control', 'private, no-store');
      }

      if (
        req.method.toUpperCase() === 'HEAD' ||
        upstreamRes.status === 304 ||
        upstreamRes.status === 204 ||
        !upstreamRes.body
      ) {
        await upstreamRes.body?.cancel().catch(() => undefined);
        res.end();
        return;
      }

      // 将 Web ReadableStream 转为 Node Readable 直接管道透传至响应流（零整包堆缓冲）
      const nodeStream = Readable.fromWeb(
        upstreamRes.body as unknown as WebReadableStream<Uint8Array>,
      );
      await pipeline(nodeStream, res);
    } catch (err) {
      if (!res.headersSent) {
        if (!timedOut && abortController.signal.aborted) {
          return;
        }
        const isTimeout =
          timedOut ||
          (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError'));
        res.setHeader('Cache-Control', 'private, no-store');
        res
          .status(isTimeout ? 504 : 502)
          .type('text/plain; charset=utf-8')
          .send(isTimeout ? 'Gateway Timeout' : 'Bad Gateway');
      } else if (!res.destroyed && !res.writableEnded) {
        res.destroy();
      }
    } finally {
      clearTimeout(timeoutTimer);
      res.off('close', handleClientClose);
    }
  };
}
