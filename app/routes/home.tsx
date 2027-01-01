import { data, useMatches, type HeadersArgs } from 'react-router';
import { createPortalServerClient } from '~/api/client.server';
import {
  EXT_PORTAL_ERROR_CODES,
  isNeutralSiteUnavailableError,
  PortalApiError,
} from '~/api/errors';
import type { PortalHomeVO } from '~/api/types';
import type { PortalErrorPayload } from '~/components/PortalErrorPages';
import { PortalHomeBlocks } from '~/components/PortalHomeBlocks';
import { PortalThreeDimCache } from '~/lib/cache.server';
import {
  portalCacheContext,
  runtimeConfigContext,
  trustedRequestMetaContext,
} from '~/lib/context.server';
import { getBuiltinPortalMessages } from '~/lib/i18n';
import { collectHomeFaqItems } from '~/lib/portal-content';
import {
  normalizeRouteLocaleSegment,
  normalizeRouteSiteCodeSegment,
  type RouteScope,
} from '~/lib/route-scope';
import {
  buildFaqPageJsonLd,
  buildOrganizationJsonLd,
  buildPortalMeta,
  buildWebSiteJsonLd,
  extractPortalLayoutMatch,
  type PortalJsonLdNode,
} from '~/lib/seo';
import { parseServerRuntimeConfig } from '../../server/env';
import type { Route } from './+types/home';
import type { PortalLayoutLoaderData } from './portal-layout';

/**
 * 生产级多租户企业官网首页路由（替换底盘联调验证页）：
 * 1. `loader` 经三维缓存客户端调用 `GET /portal/home`（自动继承 4 态 Route Scope、互斥 Site Host Key 与可选 previewToken）；
 * 2. 携带有效 `HOME` 预览令牌时渲染后台草稿态启用区块并严格下发 `private, no-store` + `noindex`，令牌失效精准落入 403；
 * 3. `meta()` 输出首页标题、描述、Open Graph / Twitter Card、权威 Canonical、全启用语种 `hreflang`/`x-default`
 *    及 `Organization` + `WebSite`（含当前语种站内搜索 `SearchAction`）+ 条件 `FAQPage` 原生转义 JSON-LD。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const PRIVATE_NO_STORE = 'private, no-store';
const NOINDEX_HEADER = 'noindex, nofollow';

export interface HomeRouteLoaderData {
  readonly home: PortalHomeVO;
}

export function headers({ errorHeaders, loaderHeaders, parentHeaders }: HeadersArgs): Headers {
  if (errorHeaders && Array.from(errorHeaders.keys()).length > 0) {
    return errorHeaders;
  }
  const merged = new Headers(parentHeaders);
  loaderHeaders.forEach((value, key) => {
    merged.set(key, value);
  });
  return merged;
}

export function meta({ matches, loaderData }: Route.MetaArgs) {
  const layout = extractPortalLayoutMatch(matches);
  const bootstrap = layout?.bootstrap;
  const canonicalOrigin = layout?.canonicalOrigin;

  const jsonLd: PortalJsonLdNode[] = [
    buildOrganizationJsonLd({ bootstrap, canonicalOrigin }),
    buildWebSiteJsonLd({ bootstrap, canonicalOrigin }),
  ];

  // 当首页存在启用且非空的 faq 区块时，自动追加标准 FAQPage JSON-LD 结构化数据
  const blocks = loaderData?.home?.blocks ?? [];
  const faqItems = collectHomeFaqItems(blocks);
  const faqJsonLd = buildFaqPageJsonLd(faqItems);
  if (faqJsonLd) {
    jsonLd.push(faqJsonLd);
  }

  return buildPortalMeta({
    bootstrap,
    scope: layout?.scope,
    canonicalOrigin,
    previewMode: Boolean(layout?.previewMode || loaderData?.home?.previewMode),
    innerPath: '/',
    isHome: true,
    jsonLd,
  });
}

function buildErrorHeaders(status: number, retryAfterSeconds?: number): HeadersInit {
  return {
    'Cache-Control': PRIVATE_NO_STORE,
    'X-Robots-Tag': NOINDEX_HEADER,
    ...(status === 503 && retryAfterSeconds ? { 'Retry-After': String(retryAfterSeconds) } : {}),
  };
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const validSiteCode = normalizeRouteSiteCodeSegment(params.siteCode);
  const validLocale = normalizeRouteLocaleSegment(params.locale);
  const previewToken = url.searchParams.get('previewToken')?.trim() || null;

  const config = context.get(runtimeConfigContext) ?? parseServerRuntimeConfig();
  const cache =
    context.get(portalCacheContext) ??
    new PortalThreeDimCache({
      maxEntries: config.cacheMaxEntries,
      defaultTtlMs: config.cacheTtlMs,
    });
  const requestMeta = context.get(trustedRequestMetaContext);

  const client = createPortalServerClient({
    config,
    cache,
    requestMeta,
    siteCode: validSiteCode,
    locale: validLocale,
    previewToken,
    traceId: request.headers.get('x-trace-id'),
  });

  let home: PortalHomeVO;
  try {
    home = await client.getHome();
  } catch (err) {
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
          { status: 403, headers: buildErrorHeaders(403) },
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
          { status: 503, headers: buildErrorHeaders(503, 300) },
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
          { status: 404, headers: buildErrorHeaders(404) },
        );
      }
    }
    throw data<PortalErrorPayload>(
      {
        kind: 'unavailable-503',
        code: 503,
        neutral: true,
        retryAfterSeconds: 60,
        message: '门户首页内容服务暂时不可用',
      },
      { status: 503, headers: buildErrorHeaders(503, 60) },
    );
  }

  const responseHeaders = new Headers();
  if (home.previewMode || previewToken) {
    responseHeaders.set('Cache-Control', PRIVATE_NO_STORE);
    responseHeaders.set('X-Robots-Tag', NOINDEX_HEADER);
  }

  return data<HomeRouteLoaderData>({ home }, { status: 200, headers: responseHeaders });
}

function usePortalLayoutData(): PortalLayoutLoaderData | undefined {
  const matches = useMatches();
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const candidate = matches[index]?.loaderData as Partial<PortalLayoutLoaderData> | undefined;
    if (candidate?.bootstrap && candidate?.scope) {
      return candidate as PortalLayoutLoaderData;
    }
  }
  return undefined;
}

export default function HomeRoute({ loaderData }: Route.ComponentProps) {
  const layoutData = usePortalLayoutData();
  const bootstrap = layoutData?.bootstrap;
  const scope: RouteScope = layoutData?.scope ?? { siteCode: null, locale: null };
  const messages = layoutData?.messages ?? getBuiltinPortalMessages(bootstrap?.currentLocale);

  return (
    <PortalHomeBlocks
      blocks={loaderData.home.blocks}
      bootstrap={bootstrap}
      scope={scope}
      messages={messages}
    />
  );
}
