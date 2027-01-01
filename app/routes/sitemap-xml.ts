import { createPortalServerClient } from '~/api/client.server';
import {
  EXT_PORTAL_ERROR_CODES,
  isNeutralSiteUnavailableError,
  PortalApiError,
} from '~/api/errors';
import { PortalThreeDimCache } from '~/lib/cache.server';
import {
  portalCacheContext,
  runtimeConfigContext,
  trustedRequestMetaContext,
} from '~/lib/context.server';
import { normalizeRouteLocaleSegment } from '~/lib/route-scope';
import {
  buildCanonicalAbsoluteUrl,
  buildCanonicalLocalizedPath,
  formatSitemapLastmod,
  mapPortalEntryTypeToPath,
  PORTAL_SITEMAP_STATIC_PATHS,
  resolveCanonicalPublicOrigin,
} from '~/lib/seo';
import { parseServerRuntimeConfig } from '../../server/env';
import type { Route } from './+types/sitemap-xml';

/**
 * 顶层动态站点地图资源路由（GET /sitemap.xml，严格注册在动态 `:locale` 路由之前）：
 * 1. 基于 `/portal/sitemap-data` 仅按权威公网基址（`https://<primaryDomain>` -> `PORTAL_PUBLIC_ORIGIN`）
 *    生成含 `xmlns:xhtml` 多语种 `hreflang` 与 `x-default` 声明的标准 XML（零反射入站 Host）；
 * 2. 覆盖全部 7 个公开业务静态根入口（全启用语种）以及全部已发布条目的精确 `availableLocales` 路径；
 * 3. 无权威公网基址时安全返回空 `<urlset/>` + `Cache-Control: private, no-store`（绝不输出 127.0.0.1）；
 * 4. 站点不可用（131001/131003）返回 404，维护中（131002）或上游异常返回 503 并带 Retry-After。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const XML_CONTENT_TYPE = 'application/xml; charset=utf-8';
const PUBLIC_SITEMAP_CACHE = 'public, s-maxage=300, stale-while-revalidate=600';
const PRIVATE_NO_STORE = 'private, no-store';
const EMPTY_SITEMAP_XML =
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml"/>\n';

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function dedupeValidLocales(rawLocales: readonly string[], fallback: string): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const source = rawLocales.length > 0 ? rawLocales : [fallback];

  for (const raw of source) {
    const normalized = normalizeRouteLocaleSegment(raw) ?? raw.trim();
    if (!normalized) {
      continue;
    }
    const key = normalized.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(normalized);
    }
  }
  return result.length > 0 ? result : [fallback];
}

function renderLocalizedUrlGroup(params: {
  readonly canonicalOrigin: string;
  readonly innerPath: string;
  readonly locales: readonly string[];
  readonly defaultLocale: string;
  readonly lastmod?: string | null;
}): string[] {
  const { canonicalOrigin, innerPath, locales, defaultLocale, lastmod } = params;
  const alternates: Array<{ readonly locale: string; readonly href: string }> = [];

  for (const locale of locales) {
    const localizedPath = buildCanonicalLocalizedPath(innerPath, locale, defaultLocale);
    const absoluteUrl = buildCanonicalAbsoluteUrl(canonicalOrigin, localizedPath);
    if (absoluteUrl) {
      alternates.push({ locale, href: absoluteUrl });
    }
  }

  if (alternates.length === 0) {
    return [];
  }

  const defaultAlt =
    alternates.find((item) => item.locale.toLowerCase() === defaultLocale.toLowerCase()) ??
    alternates[0];

  const alternateLines = alternates.map(
    (alt) =>
      `    <xhtml:link rel="alternate" hreflang="${escapeXml(alt.locale)}" href="${escapeXml(alt.href)}"/>`,
  );
  if (defaultAlt) {
    alternateLines.push(
      `    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(defaultAlt.href)}"/>`,
    );
  }

  const lastmodLine = lastmod ? `    <lastmod>${escapeXml(lastmod)}</lastmod>` : null;

  return alternates.map((current) => {
    const lines = [
      '  <url>',
      `    <loc>${escapeXml(current.href)}</loc>`,
      ...(lastmodLine ? [lastmodLine] : []),
      ...alternateLines,
      '  </url>',
    ];
    return lines.join('\n');
  });
}

function buildErrorResponse(status: 404 | 503, retryAfterSeconds?: number): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': PRIVATE_NO_STORE,
    'X-Robots-Tag': 'noindex, nofollow',
  };
  if (status === 503 && retryAfterSeconds) {
    headers['Retry-After'] = String(retryAfterSeconds);
  }
  return new Response(status === 404 ? 'Not Found\n' : 'Service Unavailable\n', {
    status,
    headers,
  });
}

export async function loader({ request, context }: Route.LoaderArgs): Promise<Response> {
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
    traceId: request.headers.get('x-trace-id'),
  });

  let sitemapData;
  try {
    sitemapData = await client.getSitemapData();
  } catch (err) {
    if (err instanceof PortalApiError) {
      if (isNeutralSiteUnavailableError(err) || err.httpStatus === 404) {
        return buildErrorResponse(404);
      }
      if (err.code === EXT_PORTAL_ERROR_CODES.SITE_MAINTENANCE) {
        return buildErrorResponse(503, 300);
      }
    }
    return buildErrorResponse(503, 60);
  }

  // 1. 严格基于零反射权威公网基址收敛；无权威基址时返回空 urlset 且禁止公共缓存
  const canonicalOrigin = resolveCanonicalPublicOrigin(
    sitemapData.primaryDomain,
    config.publicOrigin,
  );
  if (!canonicalOrigin) {
    return new Response(EMPTY_SITEMAP_XML, {
      status: 200,
      headers: {
        'Content-Type': XML_CONTENT_TYPE,
        'Cache-Control': PRIVATE_NO_STORE,
      },
    });
  }

  const defaultLocale =
    normalizeRouteLocaleSegment(sitemapData.defaultLocale) ??
    sitemapData.defaultLocale?.trim() ??
    'zh-CN';
  const enabledLocales = dedupeValidLocales(sitemapData.enabledLocales, defaultLocale);
  const enabledLocaleSet = new Set(enabledLocales.map((loc) => loc.toLowerCase()));

  const urlBlocks: string[] = [];

  // 2. 7 个固定公开业务根入口 × 站点全部启用语种
  for (const staticPath of PORTAL_SITEMAP_STATIC_PATHS) {
    urlBlocks.push(
      ...renderLocalizedUrlGroup({
        canonicalOrigin,
        innerPath: staticPath,
        locales: enabledLocales,
        defaultLocale,
      }),
    );
  }

  // 3. 后端全部已发布业务条目 × 每条目精确 availableLocales（去重防 NEWS/NOTICE 重复路径）
  const seenEntryPaths = new Set<string>();
  for (const entry of sitemapData.entries) {
    const innerPath = mapPortalEntryTypeToPath(entry.entryType, entry.slug);
    if (!innerPath || seenEntryPaths.has(innerPath)) {
      continue;
    }
    seenEntryPaths.add(innerPath);

    const rawAvailable = Array.isArray(entry.availableLocales) ? entry.availableLocales : [];
    const filteredLocales = dedupeValidLocales(rawAvailable, defaultLocale).filter((loc) =>
      enabledLocaleSet.has(loc.toLowerCase()),
    );
    const entryLocales = filteredLocales.length > 0 ? filteredLocales : [defaultLocale];

    urlBlocks.push(
      ...renderLocalizedUrlGroup({
        canonicalOrigin,
        innerPath,
        locales: entryLocales,
        defaultLocale,
        lastmod: formatSitemapLastmod(entry.updateTime),
      }),
    );
  }

  const xmlBody = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...urlBlocks,
    '</urlset>',
    '',
  ].join('\n');

  return new Response(xmlBody, {
    status: 200,
    headers: {
      'Content-Type': XML_CONTENT_TYPE,
      'Cache-Control': PUBLIC_SITEMAP_CACHE,
      Vary: 'Host',
    },
  });
}
