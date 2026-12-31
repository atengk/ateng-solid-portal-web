import { data, Outlet, redirect, type HeadersArgs } from 'react-router';
import { createPortalServerClient } from '~/api/client.server';
import { isNeutralSiteUnavailableError, PortalApiError } from '~/api/errors';
import type { PortalBootstrapVO } from '~/api/types';
import { PortalThreeDimCache } from '~/lib/cache.server';
import {
  portalCacheContext,
  runtimeConfigContext,
  trustedRequestMetaContext,
} from '~/lib/context.server';
import type { PortalUiMessages } from '~/lib/i18n';
import { loadPortalUiMessages } from '~/lib/i18n.server';
import {
  buildDefaultLocaleCanonicalRedirect,
  normalizeRouteLocaleSegment,
  normalizeRouteSiteCodeSegment,
  type RouteScope,
} from '~/lib/route-scope';
import { parseServerRuntimeConfig } from '../../server/env';
import type { Route } from './+types/portal-layout';

/**
 * 门户 4 态共享路由作用域布局壳（portal-layout）：
 * 1. 严格校验路径中的 :siteCode 与 :locale（非合法 BCP-47 段立即 404）；
 * 2. 以互斥 Site Host Key 调 /portal/bootstrap 并加载 ext-i18n 弱联动 UI 词典；
 * 3. 若显式 :locale 等于站点当前 defaultLocale，返回 301 永久重定向至无前缀规范路径；
 * 4. 按公开/兜底/预览/错误场景输出精确 Cache-Control、Vary: Host 与 X-Robots-Tag 响应头。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const PUBLIC_CACHE_CONTROL = 'public, s-maxage=60, stale-while-revalidate=300';
const PRIVATE_NO_STORE = 'private, no-store';
const NOINDEX_HEADER = 'noindex, nofollow';

export interface PortalLayoutLoaderData {
  readonly scope: RouteScope;
  readonly siteHostKey: string;
  readonly bootstrap: PortalBootstrapVO;
  readonly messages: PortalUiMessages;
  readonly previewMode: boolean;
}

export function headers({ loaderHeaders, errorHeaders }: HeadersArgs): Headers {
  if (errorHeaders) {
    return errorHeaders;
  }
  return loaderHeaders;
}

function buildErrorHeaders(status: number, extra?: Record<string, string>): HeadersInit {
  return {
    'Cache-Control': PRIVATE_NO_STORE,
    'X-Robots-Tag': NOINDEX_HEADER,
    ...(status === 503 ? { 'Retry-After': '60' } : {}),
    ...extra,
  };
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const url = new URL(request.url);

  // 1. 校验路径中的可选 siteCode 与 locale 段
  const rawSiteCode = params.siteCode;
  let validSiteCode: string | null = null;
  if (rawSiteCode !== undefined) {
    validSiteCode = normalizeRouteSiteCodeSegment(rawSiteCode);
    if (!validSiteCode) {
      throw data(
        { code: 131001, neutral: true, message: '无效的站点编码' },
        { status: 404, headers: buildErrorHeaders(404) },
      );
    }
  }

  const rawLocale = params.locale;
  let validLocale: string | null = null;
  if (rawLocale !== undefined) {
    validLocale = normalizeRouteLocaleSegment(rawLocale);
    if (!validLocale) {
      throw data(
        { code: 404, neutral: true, message: '页面不存在' },
        { status: 404, headers: buildErrorHeaders(404) },
      );
    }
  }

  const scope: RouteScope = {
    siteCode: validSiteCode,
    locale: validLocale,
  };

  const config = context.get(runtimeConfigContext) ?? parseServerRuntimeConfig();
  const cache =
    context.get(portalCacheContext) ??
    new PortalThreeDimCache({
      maxEntries: config.cacheMaxEntries,
      defaultTtlMs: config.cacheTtlMs,
    });
  const requestMeta = context.get(trustedRequestMetaContext);
  const previewToken = url.searchParams.get('previewToken')?.trim() || null;

  const client = createPortalServerClient({
    config,
    cache,
    requestMeta,
    siteCode: validSiteCode,
    locale: validLocale,
    previewToken,
    traceId: request.headers.get('x-trace-id'),
  });

  // 2. 拉取站点引导配置（强校验多租户可用性与启用语种）
  let bootstrap: PortalBootstrapVO;
  try {
    bootstrap = await client.getBootstrap();
  } catch (err) {
    if (err instanceof PortalApiError) {
      const retryAfter = err.code === 131002 ? '300' : err.httpStatus === 503 ? '60' : undefined;
      throw data(
        {
          code: err.code,
          neutral: isNeutralSiteUnavailableError(err),
          message: err.message,
          traceId: err.traceId,
        },
        {
          status: err.httpStatus,
          headers: buildErrorHeaders(
            err.httpStatus,
            retryAfter ? { 'Retry-After': retryAfter } : undefined,
          ),
        },
      );
    }
    throw data(
      { code: 503, neutral: true, message: '门户服务暂时不可用' },
      { status: 503, headers: buildErrorHeaders(503) },
    );
  }

  // 3. 命中站点动态 defaultLocale 前缀时返回 301 永久归一重定向（保留查询串）
  const canonicalRedirect = buildDefaultLocaleCanonicalRedirect(url, scope, bootstrap.defaultLocale);
  if (canonicalRedirect) {
    throw redirect(canonicalRedirect, {
      status: 301,
      headers: {
        'Cache-Control': 'public, max-age=300',
        Vary: 'Host',
      },
    });
  }

  // 4. 弱联动拉取 ext-i18n UI 词典（1.5s 超时 + 60s 负缓存，失败静默回落内置静态词典）
  const messages = await loadPortalUiMessages({
    config,
    cache,
    locale: bootstrap.currentLocale || bootstrap.defaultLocale,
  });

  // 5. 组装精确缓存与爬虫响应头
  const responseHeaders = new Headers();
  if (bootstrap.previewMode || previewToken) {
    responseHeaders.set('Cache-Control', PRIVATE_NO_STORE);
    responseHeaders.set('X-Robots-Tag', NOINDEX_HEADER);
  } else {
    responseHeaders.set('Cache-Control', PUBLIC_CACHE_CONTROL);
    responseHeaders.set('Vary', 'Host');
    if (scope.siteCode) {
      responseHeaders.set('X-Robots-Tag', NOINDEX_HEADER);
    }
  }

  return data<PortalLayoutLoaderData>(
    {
      scope,
      siteHostKey: client.hostResolution.siteHostKey,
      bootstrap,
      messages,
      previewMode: Boolean(bootstrap.previewMode || previewToken),
    },
    {
      status: 200,
      headers: responseHeaders,
    },
  );
}

export default function PortalLayoutRoute() {
  return <Outlet />;
}
