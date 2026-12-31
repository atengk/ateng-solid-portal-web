/**
 * 共享 4 态路由作用域（Route Scope）与多语种路径工具（纯同构模块，零服务端依赖）：
 * 支持 `/`、`/:locale/**`、`/s/:siteCode/**`、`/s/:siteCode/:locale/**` 四种路径形态，
 * 全站站内导航、语种切换与默认语种 `301` 归一均经本模块统一计算。
 *
 * @author Ateng
 * @since 2027-01-01
 */

/** 严格带区域段的 BCP-47 语种前缀模式（如 zh-CN / en-US / ja-JP），绝不与单段业务根路径碰撞 */
const STRICT_LOCALE_SEGMENT_REGEX = /^[a-z]{2,3}-[a-z0-9]{2,8}$/i;
const SITE_CODE_SEGMENT_REGEX = /^[a-z0-9][a-z0-9_-]{1,31}$/;

export interface RouteScope {
  /** 可选兜底站点编码（来自 /s/:siteCode 路径段） */
  readonly siteCode: string | null;
  /** 可选显式次语种路径前缀（经 BCP-47 规范化，如 en-US） */
  readonly locale: string | null;
}

export interface ParsedRouteScope {
  readonly scope: RouteScope;
  /** 剥离 /s/:siteCode 与 /:locale 前缀后的业务内层路径（恒以 / 开头） */
  readonly innerPath: string;
}

export interface PortalHrefOptions {
  /** 当前站点默认语种；当目标语种等于默认语种时自动省略语种前缀 */
  readonly defaultLocale?: string | null;
  /** 显式覆盖目标语种（用于语种切换器，传 null 表示切回默认语种） */
  readonly overrideLocale?: string | null;
  /** 可选保留的查询串（如 ?previewToken=ptk_...） */
  readonly search?: string;
}

/**
 * 校验并规范化严格 BCP-47 语种路径段（如 en-us -> en-US），非法段返回 null。
 */
export function normalizeRouteLocaleSegment(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace('_', '-');
  if (!STRICT_LOCALE_SEGMENT_REGEX.test(trimmed)) {
    return null;
  }
  const dashIdx = trimmed.indexOf('-');
  if (dashIdx < 0) return null;
  const lang = trimmed.slice(0, dashIdx).toLowerCase();
  const region = trimmed.slice(dashIdx + 1).toUpperCase();
  return `${lang}-${region}`;
}

/**
 * 校验路径中的兜底站点编码段，非法返回 null。
 */
export function normalizeRouteSiteCodeSegment(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  return SITE_CODE_SEGMENT_REGEX.test(normalized) ? normalized : null;
}

/**
 * 解析任意站内 pathname 的 4 态 RouteScope 与内层业务路径。
 */
export function parseRouteScope(pathname: string): ParsedRouteScope {
  const segments = pathname.split('/').filter(Boolean);
  let cursor = 0;
  let siteCode: string | null = null;
  let locale: string | null = null;

  if (segments[0] === 's' && segments[1]) {
    const validSite = normalizeRouteSiteCodeSegment(segments[1]);
    if (validSite) {
      siteCode = validSite;
      cursor = 2;
    }
  }

  const candidateLocale = segments[cursor];
  if (candidateLocale) {
    const validLocale = normalizeRouteLocaleSegment(candidateLocale);
    if (validLocale) {
      locale = validLocale;
      cursor += 1;
    }
  }

  const rest = segments.slice(cursor);
  const innerPath = rest.length > 0 ? `/${rest.join('/')}` : '/';

  return {
    scope: { siteCode, locale },
    innerPath,
  };
}

function isExternalOrFragmentHref(href: string): boolean {
  const trimmed = href.trim();
  return (
    trimmed.startsWith('#') ||
    /^https?:\/\//i.test(trimmed) ||
    /^mailto:/i.test(trimmed) ||
    /^tel:/i.test(trimmed)
  );
}

/**
 * 基于当前 RouteScope 构造站内规范路径（自动继承 siteCode 与非默认语种前缀，外链原样透传）。
 */
export function portalHref(
  scope: RouteScope,
  targetPath: string,
  options: PortalHrefOptions = {},
): string {
  const trimmed = targetPath.trim();
  if (!trimmed) return portalHref(scope, '/', options);
  if (isExternalOrFragmentHref(trimmed)) {
    return trimmed;
  }

  // 分离目标路径自带的查询串与锚点
  const hashIdx = trimmed.indexOf('#');
  const hashPart = hashIdx >= 0 ? trimmed.slice(hashIdx) : '';
  const withoutHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
  const queryIdx = withoutHash.indexOf('?');
  const pathPart = queryIdx >= 0 ? withoutHash.slice(0, queryIdx) : withoutHash;
  const targetQuery = queryIdx >= 0 ? withoutHash.slice(queryIdx) : '';

  const normalizedInner = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
  const effectiveLocaleRaw =
    options.overrideLocale !== undefined ? options.overrideLocale : scope.locale;
  const effectiveLocale = normalizeRouteLocaleSegment(effectiveLocaleRaw);
  const defaultLocale = options.defaultLocale?.trim().toLowerCase() ?? null;

  const includeLocale = Boolean(
    effectiveLocale && (!defaultLocale || effectiveLocale.toLowerCase() !== defaultLocale),
  );

  const prefixes: string[] = [];
  if (scope.siteCode) {
    prefixes.push(`/s/${scope.siteCode}`);
  }
  if (includeLocale && effectiveLocale) {
    prefixes.push(`/${effectiveLocale}`);
  }

  const prefix = prefixes.join('');
  const joinedPath =
    normalizedInner === '/' ? prefix || '/' : `${prefix}${normalizedInner}`.replace(/\/{2,}/g, '/');

  const finalSearch = options.search !== undefined ? options.search : targetQuery;
  const normalizedSearch =
    finalSearch && !finalSearch.startsWith('?') ? `?${finalSearch}` : finalSearch;

  return `${joinedPath}${normalizedSearch}${hashPart}`;
}

/**
 * 若当前请求路径显式携带了等于站点 defaultLocale 的语种前缀，返回应 301 重定向的无前缀规范路径（保留查询串）；
 * 否则返回 null。
 */
export function buildDefaultLocaleCanonicalRedirect(
  url: URL,
  scope: RouteScope,
  defaultLocale: string,
): string | null {
  if (!scope.locale || !defaultLocale) {
    return null;
  }
  if (scope.locale.toLowerCase() !== defaultLocale.trim().toLowerCase()) {
    return null;
  }
  const { innerPath } = parseRouteScope(url.pathname);
  return portalHref(
    { siteCode: scope.siteCode, locale: null },
    innerPath,
    { defaultLocale, overrideLocale: null, search: url.search },
  );
}
