import { data, Outlet, redirect, type HeadersArgs } from 'react-router';
import { createPortalServerClient } from '~/api/client.server';
import { EXT_PORTAL_ERROR_CODES, isNeutralSiteUnavailableError, PortalApiError } from '~/api/errors';
import type { PortalBootstrapVO } from '~/api/types';
import {
  PortalErrorView,
  type PortalErrorKind,
  type PortalErrorPayload,
} from '~/components/PortalErrorPages';
import { PortalShell } from '~/components/PortalShell';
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
import { resolveCanonicalPublicOrigin } from '~/lib/seo';
import { parseServerRuntimeConfig } from '../../server/env';
import type { Route } from './+types/portal-layout';

/**
 * 门户 4 态共享路由作用域布局壳（portal-layout）：
 * 1. 校验路径中的 :siteCode 与 :locale（非合法 BCP-47 路径先验站点归属，有效站回落站点壳 404，无效站落中性 404）；
 * 2. 以互斥 Site Host Key 调 /portal/bootstrap 并弱联动加载 ext-i18n UI 词典；
 * 3. 若显式 :locale 等于站点动态 defaultLocale，返回规范化重定向：携带 previewToken 时改返 302 + private, no-store
 *    + noindex，无令牌保持 301 + Vary: Host，杜绝预览令牌进入公共缓存；
 * 4. 完整承接全错码 404/403/503 分层防泄漏响应头与 ErrorBoundary 渲染。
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
  /** 经零反射策略收敛后的站点权威公网基址（仅来自 primaryDomain -> PORTAL_PUBLIC_ORIGIN，供子路由 meta() 同构消费） */
  readonly canonicalOrigin?: string | null;
}

export function headers({ loaderHeaders, errorHeaders }: HeadersArgs): Headers {
  if (errorHeaders && Array.from(errorHeaders.keys()).length > 0) {
    return errorHeaders;
  }
  return loaderHeaders;
}

function buildErrorHeaders(status: number, retryAfterSeconds?: number): HeadersInit {
  return {
    'Cache-Control': PRIVATE_NO_STORE,
    'X-Robots-Tag': NOINDEX_HEADER,
    ...(status === 503 && retryAfterSeconds ? { 'Retry-After': String(retryAfterSeconds) } : {}),
  };
}

function classifyBootstrapError(err: PortalApiError): {
  kind: PortalErrorKind;
  status: number;
  neutral: boolean;
  retryAfterSeconds?: number;
} {
  if (err.code === EXT_PORTAL_ERROR_CODES.SITE_MAINTENANCE) {
    return { kind: 'maintenance-503', status: 503, neutral: true, retryAfterSeconds: 300 };
  }
  if (err.code === EXT_PORTAL_ERROR_CODES.PREVIEW_TOKEN_INVALID) {
    return { kind: 'preview-403', status: 403, neutral: true };
  }
  if (isNeutralSiteUnavailableError(err)) {
    return { kind: 'neutral-404', status: 404, neutral: true };
  }
  if (err.httpStatus === 503) {
    return { kind: 'unavailable-503', status: 503, neutral: true, retryAfterSeconds: 60 };
  }
  if (err.httpStatus === 404) {
    return { kind: 'neutral-404', status: 404, neutral: true };
  }
  return { kind: 'unavailable-503', status: 503, neutral: true, retryAfterSeconds: 60 };
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const url = new URL(request.url);

  // 1. 校验可选 siteCode 与 locale 段
  const rawSiteCode = params.siteCode;
  let validSiteCode: string | null = null;
  if (rawSiteCode !== undefined) {
    validSiteCode = normalizeRouteSiteCodeSegment(rawSiteCode);
    if (!validSiteCode) {
      throw data<PortalErrorPayload>(
        {
          kind: 'neutral-404',
          code: EXT_PORTAL_ERROR_CODES.SITE_NOT_FOUND,
          neutral: true,
          message: '无效的站点编码',
        },
        { status: 404, headers: buildErrorHeaders(404) },
      );
    }
  }

  // 当 :locale 路由段不是合法 BCP-47 语种（如访问 /missing-page 或 /s/acme/missing-page），
  // 需先拉取默认语种 bootstrap：有效站点展示站点壳 404，无效站点/停用租户仍落中性 404。
  const rawLocale = params.locale;
  let validLocale: string | null = null;
  let unmatchedSingleSegment = false;
  if (rawLocale !== undefined) {
    validLocale = normalizeRouteLocaleSegment(rawLocale);
    if (!validLocale) {
      unmatchedSingleSegment = true;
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
      const classified = classifyBootstrapError(err);
      throw data<PortalErrorPayload>(
        {
          kind: classified.kind,
          code: err.code,
          neutral: classified.neutral,
          message: err.message,
          traceId: err.traceId,
          retryAfterSeconds: classified.retryAfterSeconds,
        },
        {
          status: classified.status,
          headers: buildErrorHeaders(classified.status, classified.retryAfterSeconds),
        },
      );
    }
    throw data<PortalErrorPayload>(
      {
        kind: 'unavailable-503',
        code: 503,
        neutral: true,
        retryAfterSeconds: 60,
        message: '门户服务暂时不可用',
      },
      { status: 503, headers: buildErrorHeaders(503, 60) },
    );
  }

  // 3. 若命中有效站点的非语种未知路径，加载 UI 词典后抛出站点壳 404（含当前站点品牌与回首页）
  if (unmatchedSingleSegment) {
    const messages = await loadPortalUiMessages({
      config,
      cache,
      locale: bootstrap.currentLocale || bootstrap.defaultLocale,
    });
    throw data<PortalErrorPayload>(
      {
        kind: 'site-404',
        code: 404,
        neutral: false,
        message: '页面不存在或已下线',
        bootstrap,
        scope: { siteCode: validSiteCode, locale: null },
        messages,
      },
      { status: 404, headers: buildErrorHeaders(404) },
    );
  }

  // 4. 命中站点动态 defaultLocale 前缀时返回归一重定向（携带 previewToken 时严格改返 302 + private, no-store 防污染公网缓存）
  const canonicalRedirect = buildDefaultLocaleCanonicalRedirect(url, scope, bootstrap.defaultLocale);
  if (canonicalRedirect) {
    if (previewToken) {
      throw redirect(canonicalRedirect, {
        status: 302,
        headers: {
          'Cache-Control': PRIVATE_NO_STORE,
          'X-Robots-Tag': NOINDEX_HEADER,
        },
      });
    }
    throw redirect(canonicalRedirect, {
      status: 301,
      headers: {
        'Cache-Control': 'public, max-age=300',
        Vary: 'Host',
      },
    });
  }

  // 5. 弱联动拉取 ext-i18n UI 词典（1.5s 超时 + 60s 负缓存，失败静默回落内置静态词典）
  const messages = await loadPortalUiMessages({
    config,
    cache,
    locale: bootstrap.currentLocale || bootstrap.defaultLocale,
  });

  // 6. 组装精确缓存与爬虫响应头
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

  const canonicalOrigin = resolveCanonicalPublicOrigin(
    bootstrap.primaryDomain,
    config.publicOrigin,
  );

  return data<PortalLayoutLoaderData>(
    {
      scope,
      siteHostKey: client.hostResolution.siteHostKey,
      bootstrap,
      messages,
      previewMode: Boolean(bootstrap.previewMode || previewToken),
      canonicalOrigin,
    },
    {
      status: 200,
      headers: responseHeaders,
    },
  );
}

export default function PortalLayoutRoute({ loaderData }: Route.ComponentProps) {
  return (
    <PortalShell
      bootstrap={loaderData.bootstrap}
      scope={loaderData.scope}
      messages={loaderData.messages}
      previewMode={loaderData.previewMode}
    >
      <Outlet />
    </PortalShell>
  );
}

export function ErrorBoundary({ error, loaderData }: Route.ErrorBoundaryProps) {
  const layoutContext = loaderData
    ? {
        bootstrap: loaderData.bootstrap,
        scope: loaderData.scope,
        messages: loaderData.messages,
      }
    : undefined;

  return <PortalErrorView error={error} layoutContext={layoutContext} />;
}
