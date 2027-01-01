import {
  mapPortalCodeToHttpStatus,
  PortalApiError,
  type PortalEndpointKind,
} from '~/api/errors';
import type {
  PortalCaptchaVO,
  PortalDownloadUrlVO,
  PortalLeadSubmitRequest,
  PortalLeadSubmitVO,
  ResultEnvelope,
} from '~/api/types';
import { normalizeRouteSiteCodeSegment } from '~/lib/route-scope';
import { sanitizeSafeUrl } from '~/lib/safe-hast';

/**
 * 浏览器端轻量同源代理客户端（直连 Express Scoped Portal Proxy，零服务端模块依赖）：
 * 1. 专用于交互型公开写/签链接口：图形验证码（GET /portal/captcha）、商务留资（POST /portal/leads）
 *    与资料下载签链（GET /portal/downloads/:id/url）；
 * 2. 严格守卫 Site Host Key 二选一互斥不变量：位于 /s/:siteCode/** 时仅注入合法 X-Portal-Site-Code，
 *    独立域名态绝不伪造 X-Portal-Host（由边缘代理按可信入站 Host 注入）；
 * 3. 统一解包后端 Result<T>，兼容双形态 429 限流（网关 HTTP 429 与应用层 HTTP 200 + Result.code=429/131015）、
 *    @Idempotent 10 秒防重（40003 -> 409）、超限请求体（413）并透传 Retry-After 秒数；
 * 4. 提供经安全协议白名单校验的同页文件下载触发器，避免 window.open 被浏览器弹窗拦截。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export interface PortalProxyClientOptions {
  /** 可选兜底站点编码（来自 RouteScope.siteCode，非空时注入 X-Portal-Site-Code） */
  readonly siteCode?: string | null;
  /** 可选当前页面语种（经 X-Locale 透传供后端错误文案与内容本地化） */
  readonly locale?: string | null;
  /** 可选外部中止信号 */
  readonly signal?: AbortSignal;
}

/**
 * 解析 HTTP `Retry-After` 响应头为正整数秒数（兼容纯秒数与 IMF-fixdate 日期两种标准形态）。
 */
export function parseRetryAfterSeconds(
  rawHeader: string | null | undefined,
  nowMs: number = Date.now(),
): number | undefined {
  if (!rawHeader) {
    return undefined;
  }
  const trimmed = rawHeader.trim();
  if (!trimmed) {
    return undefined;
  }

  // 1. 纯非负数字秒数形态（如 "60"）
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : undefined;
  }

  // 2. HTTP-date 绝对时间形态（如 "Wed, 21 Oct 2027 07:28:00 GMT"）
  const parsedDateMs = Date.parse(trimmed);
  if (Number.isFinite(parsedDateMs)) {
    const deltaSeconds = Math.ceil((parsedDateMs - nowMs) / 1000);
    return deltaSeconds > 0 ? deltaSeconds : undefined;
  }

  return undefined;
}

function buildProxyHeaders(
  options: PortalProxyClientOptions | undefined,
  hasJsonBody: boolean,
): Headers {
  const headers = new Headers({
    Accept: 'application/json',
  });
  if (hasJsonBody) {
    headers.set('Content-Type', 'application/json');
  }

  // 严守 Site Host Key 互斥不变量：仅在兜底编码作用域注入合法 X-Portal-Site-Code，永不注入 X-Portal-Host
  const validSiteCode = normalizeRouteSiteCodeSegment(options?.siteCode);
  if (validSiteCode) {
    headers.set('X-Portal-Site-Code', validSiteCode);
  }

  const locale = options?.locale?.trim();
  if (locale) {
    headers.set('X-Locale', locale);
  }

  return headers;
}

async function tryParseEnvelope<T>(res: Response): Promise<Partial<ResultEnvelope<T>> | null> {
  try {
    const parsed = (await res.json()) as unknown;
    if (parsed && typeof parsed === 'object') {
      return parsed as Partial<ResultEnvelope<T>>;
    }
    return null;
  } catch {
    return null;
  }
}

async function requestPortalProxy<T>(params: {
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly body?: unknown;
  readonly endpointKind: PortalEndpointKind;
  readonly options?: PortalProxyClientOptions;
}): Promise<T> {
  const headers = buildProxyHeaders(params.options, params.method === 'POST');

  let res: Response;
  try {
    res = await fetch(params.path, {
      method: params.method,
      headers,
      body: params.method === 'POST' ? JSON.stringify(params.body ?? {}) : undefined,
      credentials: 'same-origin',
      cache: 'no-store',
      signal: params.options?.signal,
    });
  } catch (cause) {
    throw new PortalApiError({
      code: 503,
      httpStatus: 503,
      msg: '网络连接异常，请检查网络后重试',
      endpointKind: params.endpointKind,
      cause,
    });
  }

  const retryAfterSeconds = parseRetryAfterSeconds(res.headers.get('retry-after'));
  const envelope = await tryParseEnvelope<T>(res);

  // 1. 网关或边缘代理层直接返回非 2xx（含 413 超限、429 网关限流、502/504 网关异常）
  if (!res.ok) {
    if (res.status === 413) {
      throw new PortalApiError({
        code: 413,
        httpStatus: 413,
        msg: '提交内容超过 64KB 安全上限，请精简后再试',
        endpointKind: params.endpointKind,
      });
    }

    if (res.status === 429) {
      throw new PortalApiError({
        code: typeof envelope?.code === 'number' ? envelope.code : 429,
        httpStatus: 429,
        msg: envelope?.msg || '请求过于频繁，请稍后再试',
        traceId: envelope?.traceId,
        retryAfterSeconds,
        endpointKind: params.endpointKind,
      });
    }

    if (typeof envelope?.code === 'number' && envelope.code !== 200) {
      throw new PortalApiError({
        code: envelope.code,
        httpStatus: mapPortalCodeToHttpStatus(envelope.code, params.endpointKind),
        msg: envelope.msg || `服务请求失败（${res.status}）`,
        traceId: envelope.traceId,
        retryAfterSeconds,
        endpointKind: params.endpointKind,
      });
    }

    throw new PortalApiError({
      code: res.status,
      httpStatus: res.status >= 500 ? 503 : res.status,
      msg: envelope?.msg || `服务返回异常状态 ${res.status}`,
      traceId: envelope?.traceId,
      retryAfterSeconds,
      endpointKind: params.endpointKind,
    });
  }

  // 2. HTTP 200 但响应体非合法 ResultEnvelope<T>
  if (!envelope || typeof envelope.code !== 'number') {
    throw new PortalApiError({
      code: 503,
      httpStatus: 503,
      msg: '服务响应格式异常，请稍后重试',
      endpointKind: params.endpointKind,
    });
  }

  // 3. HTTP 200 承载业务异常码（含应用层 429、131012 验证码失效、131015 联系频控、40003 防重提交等）
  if (envelope.code !== 200) {
    throw new PortalApiError({
      code: envelope.code,
      httpStatus: mapPortalCodeToHttpStatus(envelope.code, params.endpointKind),
      msg: envelope.msg || '操作失败，请稍后重试',
      traceId: envelope.traceId,
      retryAfterSeconds,
      endpointKind: params.endpointKind,
    });
  }

  return envelope.data as T;
}

/** 按需拉取门户商务留资图形验证码（仅在客户端挂载 /contact 后触发，避免爬虫刷爆限流） */
export function fetchPortalCaptcha(options?: PortalProxyClientOptions): Promise<PortalCaptchaVO> {
  return requestPortalProxy<PortalCaptchaVO>({
    method: 'GET',
    path: '/portal/captcha',
    endpointKind: 'other',
    options,
  });
}

/** 提交商务留资与预约演示表单（经同源 POST /portal/leads 代理透传） */
export function submitPortalLead(
  payload: PortalLeadSubmitRequest,
  options?: PortalProxyClientOptions,
): Promise<PortalLeadSubmitVO> {
  return requestPortalProxy<PortalLeadSubmitVO>({
    method: 'POST',
    path: '/portal/leads',
    body: payload,
    endpointKind: 'other',
    options,
  });
}

/** 获取公开资料短期签链或同源本地下载路径并触发服务端下载计数 */
export function fetchPortalDownloadUrl(
  downloadId: string,
  options?: PortalProxyClientOptions,
): Promise<PortalDownloadUrlVO> {
  const encodedId = encodeURIComponent(downloadId);
  return requestPortalProxy<PortalDownloadUrlVO>({
    method: 'GET',
    path: `/portal/downloads/${encodedId}/url`,
    endpointKind: 'content',
    options,
  });
}

/**
 * 在当前页面无弹窗拦截风险地安全触发文件下载：
 * - 经 sanitizeSafeUrl(url, 'src') 强校验仅放行 `/...` 同源路径与 `http(s)://` 签名链接，拒止 javascript:/data:/协议相对路径；
 * - 构造临时隐藏 <a download> 触发下载并立即从 DOM 清理，避免调用 window.open 被浏览器拦截。
 */
export function triggerSafeBrowserDownload(rawUrl: string, fileName?: string | null): boolean {
  const safeUrl = sanitizeSafeUrl(rawUrl, 'src');
  if (!safeUrl || typeof document === 'undefined' || !document.body) {
    return false;
  }

  const anchor = document.createElement('a');
  anchor.href = safeUrl;
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';

  const trimmedFileName = fileName?.trim();
  if (trimmedFileName) {
    anchor.download = trimmedFileName;
  }

  document.body.appendChild(anchor);
  try {
    anchor.click();
    return true;
  } finally {
    anchor.remove();
  }
}
