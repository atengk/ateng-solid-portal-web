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
import { normalizePrimaryDomain, resolveCanonicalPublicOrigin } from '~/lib/seo';
import { parseServerRuntimeConfig } from '../../server/env';
import type { Route } from './+types/robots-txt';

/**
 * 顶层动态爬虫策略资源路由（GET /robots.txt，严格注册在动态 `:locale` 路由之前）：
 * 1. 始终禁止抓取 `/search`、`/s/`、`/portal/`、`/public/`、`/storage/`、`/admin/`、`/app/`；
 * 2. 遵循零反射 SEO 收敛矩阵（ADR-0002）：仅当存在权威公网基址且满足以下任一条件时开放抓取并声明 `Sitemap:`：
 *    a) 站点已配置 `primaryDomain` 且当前可信入站主机名与归一化 `primaryDomain` 完全一致；
 *    b) 站点未配置 `primaryDomain`，但部署环境显式配置了受控静态公网基址 `PORTAL_PUBLIC_ORIGIN`；
 * 3. 未绑主域、经副域名访问或缺失权威公网基址时默认返回 `User-agent: *\nDisallow: /\n` + `private, no-store`；
 * 4. 站点不可用（131001/131003）返回 404，维护中（131002）或上游异常返回 503。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const TEXT_CONTENT_TYPE = 'text/plain; charset=utf-8';
const PUBLIC_ROBOTS_CACHE = 'public, s-maxage=300, stale-while-revalidate=600';
const PRIVATE_NO_STORE = 'private, no-store';

const DISALLOW_ALL_ROBOTS = 'User-agent: *\nDisallow: /\n';

const ALWAYS_DISALLOWED_PATHS = [
  '/search',
  '/s/',
  '/portal/',
  '/public/',
  '/storage/',
  '/admin/',
  '/app/',
] as const;

function buildOpenRobotsTxt(canonicalOrigin: string): string {
  const lines = [
    'User-agent: *',
    'Allow: /',
    ...ALWAYS_DISALLOWED_PATHS.map((path) => `Disallow: ${path}`),
    '',
    `Sitemap: ${canonicalOrigin}/sitemap.xml`,
    '',
  ];
  return lines.join('\n');
}

function buildErrorResponse(status: 404 | 503, retryAfterSeconds?: number): Response {
  const headers: Record<string, string> = {
    'Content-Type': TEXT_CONTENT_TYPE,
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

  let bootstrap;
  try {
    bootstrap = await client.getBootstrap();
  } catch (err) {
    if (err instanceof PortalApiError) {
      if (isNeutralSiteUnavailableError(err)) {
        return buildErrorResponse(404);
      }
      if (err.code === EXT_PORTAL_ERROR_CODES.SITE_MAINTENANCE) {
        return buildErrorResponse(503, 300);
      }
    }
    return buildErrorResponse(503, 60);
  }

  const normalizedPrimaryDomain = normalizePrimaryDomain(bootstrap.primaryDomain);
  const canonicalOrigin = resolveCanonicalPublicOrigin(
    bootstrap.primaryDomain,
    config.publicOrigin,
  );

  // 仅当存在权威公网基址，且（已绑主域并匹配入站主机，或单站未绑主域但显式配置 PORTAL_PUBLIC_ORIGIN）时开放抓取
  const incomingHost = requestMeta?.incomingHost?.toLowerCase() ?? null;
  const allowIndexableCrawl = Boolean(
    canonicalOrigin &&
      (normalizedPrimaryDomain ? incomingHost === normalizedPrimaryDomain : true),
  );

  if (!allowIndexableCrawl || !canonicalOrigin) {
    return new Response(DISALLOW_ALL_ROBOTS, {
      status: 200,
      headers: {
        'Content-Type': TEXT_CONTENT_TYPE,
        'Cache-Control': PRIVATE_NO_STORE,
        Vary: 'Host',
      },
    });
  }

  return new Response(buildOpenRobotsTxt(canonicalOrigin), {
    status: 200,
    headers: {
      'Content-Type': TEXT_CONTENT_TYPE,
      'Cache-Control': PUBLIC_ROBOTS_CACHE,
      Vary: 'Host',
    },
  });
}
