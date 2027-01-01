import { data, type HeadersArgs, type RouterContextProvider } from 'react-router';
import { createPortalServerClient, type PortalServerClient } from '~/api/client.server';
import {
  EXT_PORTAL_ERROR_CODES,
  isNeutralSiteUnavailableError,
  PortalApiError,
} from '~/api/errors';
import type { PortalErrorPayload } from '~/components/PortalErrorPages';
import { PortalThreeDimCache } from '~/lib/cache.server';
import {
  portalCacheContext,
  runtimeConfigContext,
  trustedRequestMetaContext,
} from '~/lib/context.server';
import {
  normalizeRouteLocaleSegment,
  normalizeRouteSiteCodeSegment,
  type RouteScope,
} from '~/lib/route-scope';
import { parseServerRuntimeConfig } from '../../server/env';

/**
 * 门户内容频道与详情路由通用服务端上下文与错码归一化工具（仅服务端 *.server.ts 使用）：
 * 1. 统一创建绑定 4 态 Route Scope、互斥 Site Host Key 与可选 previewToken 的 PortalServerClient；
 * 2. 统一将 131010/131019 映射为站点壳 404（neutral: false）、131018 映射为 403 预览失效、
 *    131002 映射为 503 维护页、131001/131003/131004 映射为中性 404；
 * 3. 提供页码解析与父子路由安全合并 headers() 工具。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export const PORTAL_PRIVATE_NO_STORE = 'private, no-store';
export const PORTAL_NOINDEX_HEADER = 'noindex, nofollow';

export interface RouteClientContext {
  readonly url: URL;
  readonly scope: RouteScope;
  readonly previewToken: string | null;
  readonly client: PortalServerClient;
}

export function createPortalRouteClient(params: {
  readonly request: Request;
  readonly routeParams: Readonly<Record<string, string | undefined>>;
  readonly context: Readonly<RouterContextProvider>;
}): RouteClientContext {
  const url = new URL(params.request.url);
  const validSiteCode = normalizeRouteSiteCodeSegment(params.routeParams.siteCode);
  const validLocale = normalizeRouteLocaleSegment(params.routeParams.locale);
  const previewToken = url.searchParams.get('previewToken')?.trim() || null;

  const config = params.context.get(runtimeConfigContext) ?? parseServerRuntimeConfig();
  const cache =
    params.context.get(portalCacheContext) ??
    new PortalThreeDimCache({
      maxEntries: config.cacheMaxEntries,
      defaultTtlMs: config.cacheTtlMs,
    });
  const requestMeta = params.context.get(trustedRequestMetaContext);

  const client = createPortalServerClient({
    config,
    cache,
    requestMeta,
    siteCode: validSiteCode,
    locale: validLocale,
    previewToken,
    traceId: params.request.headers.get('x-trace-id'),
  });

  return {
    url,
    scope: { siteCode: validSiteCode, locale: validLocale },
    previewToken,
    client,
  };
}

export function parsePositivePageParam(raw: string | null | undefined): number {
  if (!raw) {
    return 1;
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return 1;
  }
  return Math.min(parsed, 1000);
}

export function buildNoCacheErrorHeaders(status: number, retryAfterSeconds?: number): HeadersInit {
  return {
    'Cache-Control': PORTAL_PRIVATE_NO_STORE,
    'X-Robots-Tag': PORTAL_NOINDEX_HEADER,
    ...(status === 503 && retryAfterSeconds ? { 'Retry-After': String(retryAfterSeconds) } : {}),
  };
}

/**
 * 将后端门户内容接口异常归一化为 React Router `data()` 路由错误，交由 portal-layout ErrorBoundary 分层渲染。
 */
export function throwNormalizedPortalContentError(err: unknown, fallbackMessage: string): never {
  if (err instanceof PortalApiError) {
    if (err.code === EXT_PORTAL_ERROR_CODES.PREVIEW_TOKEN_INVALID) {
      throw data<PortalErrorPayload>(
        {
          kind: 'preview-403',
          code: err.code,
          neutral: false,
          message: err.message,
          traceId: err.traceId,
        },
        { status: 403, headers: buildNoCacheErrorHeaders(403) },
      );
    }

    if (
      err.code === EXT_PORTAL_ERROR_CODES.ENTRY_NOT_FOUND ||
      err.code === EXT_PORTAL_ERROR_CODES.DOWNLOAD_NOT_FOUND
    ) {
      throw data<PortalErrorPayload>(
        {
          kind: 'site-404',
          code: err.code,
          neutral: false,
          message: err.message || '内容不存在或已下线',
          traceId: err.traceId,
        },
        { status: 404, headers: buildNoCacheErrorHeaders(404) },
      );
    }

    if (err.code === EXT_PORTAL_ERROR_CODES.SITE_MAINTENANCE) {
      throw data<PortalErrorPayload>(
        {
          kind: 'maintenance-503',
          code: err.code,
          neutral: true,
          retryAfterSeconds: 300,
          message: err.message,
          traceId: err.traceId,
        },
        { status: 503, headers: buildNoCacheErrorHeaders(503, 300) },
      );
    }

    if (isNeutralSiteUnavailableError(err)) {
      throw data<PortalErrorPayload>(
        {
          kind: 'neutral-404',
          code: err.code,
          neutral: true,
          message: err.message,
          traceId: err.traceId,
        },
        { status: 404, headers: buildNoCacheErrorHeaders(404) },
      );
    }
  }

  throw data<PortalErrorPayload>(
    {
      kind: 'unavailable-503',
      code: 503,
      neutral: true,
      retryAfterSeconds: 60,
      message: fallbackMessage,
    },
    { status: 503, headers: buildNoCacheErrorHeaders(503, 60) },
  );
}

/** 合并父级 layout 与子路由 loader/error 响应头，子路由可覆写 Cache-Control 与 X-Robots-Tag */
export function mergePortalRouteHeaders({
  errorHeaders,
  loaderHeaders,
  parentHeaders,
}: HeadersArgs): Headers {
  if (errorHeaders && Array.from(errorHeaders.keys()).length > 0) {
    return errorHeaders;
  }
  const merged = new Headers(parentHeaders);
  loaderHeaders.forEach((value, key) => {
    merged.set(key, value);
  });
  return merged;
}
