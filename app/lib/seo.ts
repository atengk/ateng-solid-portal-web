import type { MetaDescriptor } from 'react-router';
import type {
  Article,
  BreadcrumbList,
  CollectionPage,
  ContactPage,
  FAQPage,
  NewsArticle,
  Organization,
  SearchAction,
  SoftwareApplication,
  TechArticle,
  Thing,
  WebPage,
  WebSite,
  WithActionConstraints,
  WithContext,
} from 'schema-dts';
import type { PortalBootstrapVO } from '~/api/types';
import { BRAND_CONFIG } from '~/config/brand';
import {
  normalizeRouteLocaleSegment,
  portalHref,
  type RouteScope,
} from '~/lib/route-scope';
import { sanitizeSafeUrl } from '~/lib/safe-hast';
import type { PortalLayoutLoaderData } from '~/routes/portal-layout';

/**
 * 门户零反射权威公网基址（Canonical Public Origin）与统一 SEO / Schema.org 生成器（纯同构模块）：
 * 1. 权威公网基址仅源自 `https://<bootstrap.primaryDomain>` -> `PORTAL_PUBLIC_ORIGIN`，
 *    严禁反射入站 Host / X-Forwarded-Host，且显式拒止回环地址（localhost / 127.0.0.1 / 0.0.0.0 / ::1）；
 * 2. 面向所有业务路由提供 `buildPortalMeta()`：统一输出 `<title>`、description、keywords、
 *    Open Graph / Twitter Card、受控 canonical + 全量可用语种 hrefLang / x-default、
 *    以及依托 React Router 原生 `<Meta />` 自动转义 `<` -> `\u003c` 的 `script:ld+json`（全仓零 dangerouslySetInnerHTML）；
 * 3. 提供全 9 类页面覆盖的 `schema-dts` 强类型 JSON-LD 工厂与 `/sitemap.xml` 条目路径映射。
 *
 * @author Ateng
 * @since 2027-01-01
 */

// ---------------------------------------------------------------------------
// 1. 权威公网基址（Canonical Public Origin）零反射收敛与路径归一化
// ---------------------------------------------------------------------------

/** `/sitemap.xml` 固定覆盖的 7 个公开业务静态根入口（严格排除 /search 与 /s/*） */
export const PORTAL_SITEMAP_STATIC_PATHS = [
  '/',
  '/products',
  '/cases',
  '/news',
  '/docs',
  '/downloads',
  '/contact',
] as const;

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set([
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  '::1',
  '[::1]',
]);

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase();
  return (
    LOOPBACK_HOSTS.has(lower) ||
    lower.endsWith('.localhost') ||
    lower.startsWith('127.')
  );
}

/**
 * 归一化后端站点 `primaryDomain`（剥离首尾空白、可选协议、端口与尾点并转小写），
 * 拦截控制字符、路径分隔符与回环主机名。
 */
export function normalizePrimaryDomain(rawDomain: string | null | undefined): string | null {
  if (!rawDomain) {
    return null;
  }
  let candidate = rawDomain.trim();
  if (!candidate) {
    return null;
  }
  // 容忍管理员误填带协议的域名，仅提取纯 hostname 校验
  if (/^https?:\/\//i.test(candidate)) {
    try {
      const parsed = new URL(candidate);
      candidate = parsed.hostname;
    } catch {
      return null;
    }
  }
  if (
    candidate.includes('/') ||
    candidate.includes('\\') ||
    candidate.includes('?') ||
    candidate.includes('#') ||
    candidate.includes('@') ||
    candidate.startsWith('[') ||
    candidate.includes(']') ||
    // eslint-disable-next-line no-control-regex
    /[\s\u0000-\u001f\u007f]/.test(candidate)
  ) {
    return null;
  }

  // 先剥离 FQDN 尾点（兼容 www.acme.example.com:443. 与 www.acme.example.com.），再校验并剥离纯数字端口
  while (candidate.endsWith('.')) {
    candidate = candidate.slice(0, -1);
  }

  const colonIdx = candidate.indexOf(':');
  if (colonIdx >= 0) {
    const portPart = candidate.slice(colonIdx + 1);
    if (!portPart || !/^\d+$/.test(portPart)) {
      return null;
    }
    candidate = candidate.slice(0, colonIdx);
  }

  while (candidate.endsWith('.')) {
    candidate = candidate.slice(0, -1);
  }
  const lower = candidate.toLowerCase();
  if (!lower || lower.length > 253 || isLoopbackHost(lower)) {
    return null;
  }
  return lower;
}

/**
 * 归一化受控环境变量 `PORTAL_PUBLIC_ORIGIN`（仅放行 http/https 公网基址，拒止回环地址与多余路径）。
 */
export function normalizeConfiguredPublicOrigin(rawOrigin: string | null | undefined): string | null {
  if (!rawOrigin) {
    return null;
  }
  const trimmed = rawOrigin.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || isLoopbackHost(hostname)) {
    return null;
  }
  return parsed.origin;
}

/**
 * 计算当前站点唯一权威公网基址（Canonical Public Origin）：
 * 1. 优先采用后端 `primaryDomain` -> `https://<normalizedPrimaryDomain>`；
 * 2. 若站点未绑定主域，回退受控环境变量 `PORTAL_PUBLIC_ORIGIN`；
 * 3. 二者皆缺失或落入回环地址时返回 null，绝不反射入站 `Host` / `X-Forwarded-Host`。
 */
export function resolveCanonicalPublicOrigin(
  primaryDomain: string | null | undefined,
  configuredPublicOrigin?: string | null,
): string | null {
  const normalizedDomain = normalizePrimaryDomain(primaryDomain);
  if (normalizedDomain) {
    return `https://${normalizedDomain}`;
  }
  return normalizeConfiguredPublicOrigin(configuredPublicOrigin);
}

/** 构造独立域名规范路径（绝不携带 /s/:siteCode，默认语种省略前缀） */
export function buildCanonicalLocalizedPath(
  innerPath: string,
  locale: string | null | undefined,
  defaultLocale: string,
): string {
  const normalizedLocale = normalizeRouteLocaleSegment(locale);
  return portalHref({ siteCode: null, locale: normalizedLocale }, innerPath, {
    defaultLocale,
    overrideLocale: normalizedLocale,
  });
}

/** 基于权威公网基址拼接绝对 URL（缺失 origin 时返回 null） */
export function buildCanonicalAbsoluteUrl(
  canonicalOrigin: string | null | undefined,
  localizedPath: string,
): string | null {
  if (!canonicalOrigin) {
    return null;
  }
  const normalizedPath = localizedPath.startsWith('/') ? localizedPath : `/${localizedPath}`;
  return `${canonicalOrigin.replace(/\/+$/, '')}${normalizedPath}`;
}

/** 将媒体或封面路径归一化为可供 OG / JSON-LD 使用的绝对安全 URL */
export function resolveAbsoluteAssetUrl(
  rawUrl: string | null | undefined,
  canonicalOrigin: string | null | undefined,
): string | undefined {
  const safe = sanitizeSafeUrl(rawUrl, 'src');
  if (!safe) {
    return undefined;
  }
  if (/^https?:\/\//i.test(safe)) {
    return safe;
  }
  if (canonicalOrigin && safe.startsWith('/')) {
    return `${canonicalOrigin.replace(/\/+$/, '')}${safe}`;
  }
  return undefined;
}

/**
 * 将后端条目类型（`PortalEntryType`）映射为公开门户规范内层路径（对齐 ADR-0002）：
 * - `PRODUCT` -> `/products/:slug`
 * - `CASE` -> `/cases/:slug`
 * - `NEWS` / `NOTICE` -> `/news/:slug`（共享规范新闻频道路径）
 * - `DOC` -> `/docs/:slug`
 * - `PAGE` -> `/pages/:slug`
 */
export function mapPortalEntryTypeToPath(entryType: string, slug: string): string | null {
  const cleanSlug = slug.trim();
  if (!cleanSlug) {
    return null;
  }
  const encodedSlug = encodeURIComponent(cleanSlug);
  switch (entryType.trim().toUpperCase()) {
    case 'PRODUCT':
      return `/products/${encodedSlug}`;
    case 'CASE':
      return `/cases/${encodedSlug}`;
    case 'NEWS':
    case 'NOTICE':
      return `/news/${encodedSlug}`;
    case 'DOC':
      return `/docs/${encodedSlug}`;
    case 'PAGE':
      return `/pages/${encodedSlug}`;
    default:
      return null;
  }
}

/**
 * 将后端 `LocalDateTime` 字符串（如 `2027-01-01 08:30:00` 或 ISO-8601）归一化为标准 W3C/ISO 时间戳。
 */
export function formatSitemapLastmod(rawTime: string | null | undefined): string | null {
  if (!rawTime) {
    return null;
  }
  const trimmed = rawTime.trim();
  if (!trimmed) {
    return null;
  }
  // 已为标准 YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  // 后端默认 Jackson 格式化为 "YYYY-MM-DD HH:mm:ss"
  const spaceDateTimeMatch = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d+)?)(Z|[+-]\d{2}:\d{2})?$/.exec(
    trimmed,
  );
  if (spaceDateTimeMatch) {
    const [, datePart, timePart, zonePart] = spaceDateTimeMatch;
    return `${datePart}T${timePart}${zonePart ?? 'Z'}`;
  }
  const parsed = Date.parse(trimmed);
  if (Number.isFinite(parsed)) {
    return new Date(parsed).toISOString();
  }
  return null;
}

// ---------------------------------------------------------------------------
// 2. React Router matches 辅助提取与 buildPortalMeta()
// ---------------------------------------------------------------------------

/** 从 React Router `meta({ matches })` 中安全提取祖先 `portal-layout` 的 loaderData */
export function extractPortalLayoutMatch(
  matches: ReadonlyArray<{ readonly data?: unknown; readonly loaderData?: unknown } | undefined>,
): PortalLayoutLoaderData | undefined {
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const match = matches[index];
    const candidate = (match?.loaderData ?? match?.data) as Partial<PortalLayoutLoaderData> | undefined;
    if (candidate?.bootstrap && candidate?.scope) {
      return candidate as PortalLayoutLoaderData;
    }
  }
  return undefined;
}

export type PortalJsonLdNode = WithContext<Thing>;

export interface BuildPortalMetaInput {
  /** 来自祖先 portal-layout 的运行态站点引导对象 */
  readonly bootstrap?: PortalBootstrapVO;
  /** 当前 4 态路由作用域（命中 siteCode 时自动 noindex 并省略 Canonical） */
  readonly scope?: RouteScope;
  /** 服务端已按零反射策略收敛后的权威公网基址（缺失时自动省略 Canonical/hreflang） */
  readonly canonicalOrigin?: string | null;
  /** 是否处于草稿预览态（预览态强制 noindex 且省略 Canonical） */
  readonly previewMode?: boolean;
  /** 当前页面不带作用域前缀的规范内层路径（如 `/`、`/products`、`/news/release-v1`） */
  readonly innerPath?: string;
  /** 是否为首页（首页优先采用 `siteName - seoTitleSuffix`） */
  readonly isHome?: boolean;
  /** 页面常规标题 */
  readonly pageTitle?: string | null;
  /** 页面专属 SEO 覆盖标题（优先级高于 pageTitle） */
  readonly seoTitle?: string | null;
  /** 页面描述（回落站点 seoDescription -> siteTagline -> 静态兜底） */
  readonly description?: string | null;
  /** 页面关键词（回落站点 seoKeywords） */
  readonly keywords?: string | null;
  /** Open Graph / Twitter 社交分享图 URL（支持相对站内路径或 http/https） */
  readonly imageUrl?: string | null;
  /** Open Graph 资源类型（默认 website，文章/案例/新闻/文档传 article） */
  readonly ogType?: 'website' | 'article';
  /** 文章发布时间（ISO 或后端时间串，ogType=article 时输出） */
  readonly publishedTime?: string | null;
  /** 文章更新时间 */
  readonly modifiedTime?: string | null;
  /** 该条目实际可用的语种列表（缺省时回落站点 enabledLocales） */
  readonly availableLocales?: readonly string[];
  /** 显式禁止收录（如 /search、错误页、空态） */
  readonly noindex?: boolean;
  /** 经 schema-dts 强类型工厂生成的结构化数据列表（经 React Router 原生 script:ld+json 转义输出） */
  readonly jsonLd?: readonly PortalJsonLdNode[];
}

function dedupeLocales(locales: readonly string[] | undefined, fallback: string): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const source = Array.isArray(locales) && locales.length > 0 ? locales : [fallback];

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

function computePageTitle(input: BuildPortalMetaInput): string {
  const siteName = input.bootstrap?.siteName?.trim() || BRAND_CONFIG.shortName;
  const suffix = input.bootstrap?.seoTitleSuffix?.trim() || siteName;
  const primaryTitle = input.seoTitle?.trim() || input.pageTitle?.trim();

  if (input.isHome && !primaryTitle) {
    const explicitSuffix = input.bootstrap?.seoTitleSuffix?.trim();
    if (explicitSuffix && explicitSuffix !== siteName) {
      return `${siteName} - ${explicitSuffix}`;
    }
    return siteName;
  }

  if (!primaryTitle) {
    return siteName;
  }

  if (primaryTitle === suffix || primaryTitle.endsWith(` - ${suffix}`)) {
    return primaryTitle;
  }
  return `${primaryTitle} - ${suffix}`;
}

/**
 * 统一构造 React Router `meta()` 返回数组：
 * - 自动装配 title、description、keywords、Open Graph、Twitter Card；
 * - 仅在存在权威公网基址且非 `/s/:siteCode`、非 `/search`、非预览、非 noindex 时输出
 *   `<link rel="canonical">` 与全量可用语种 `<link rel="alternate" hrefLang>` / `x-default`；
 * - 依托 React Router 原生 `script:ld+json` 输出经 `\u003c` 自动转义的 JSON-LD，全仓零 `dangerouslySetInnerHTML`。
 */
export function buildPortalMeta(input: BuildPortalMetaInput): MetaDescriptor[] {
  const bootstrap = input.bootstrap;
  const siteName = bootstrap?.siteName?.trim() || BRAND_CONFIG.shortName;
  const defaultLocale = bootstrap?.defaultLocale?.trim() || 'zh-CN';
  const currentLocale = bootstrap?.currentLocale?.trim() || input.scope?.locale || defaultLocale;
  const title = computePageTitle(input);
  const description =
    input.description?.trim() ||
    bootstrap?.seoDescription?.trim() ||
    bootstrap?.siteTagline?.trim() ||
    bootstrap?.slogan?.trim() ||
    BRAND_CONFIG.metaDescription;
  const keywords = input.keywords?.trim() || bootstrap?.seoKeywords?.trim() || '';
  const innerPath = input.innerPath?.trim() || '/';
  const isSearchPage = innerPath === '/search' || innerPath.startsWith('/search/');
  const isFallbackSiteScope = Boolean(input.scope?.siteCode);
  const shouldNoindex = Boolean(
    input.noindex || input.previewMode || bootstrap?.previewMode || isFallbackSiteScope || isSearchPage,
  );

  // 权威公网基址优先读取 loader 传入值，否则尝试仅从 bootstrap.primaryDomain 推导（绝不反射 Host）
  const canonicalOrigin =
    input.canonicalOrigin !== undefined
      ? input.canonicalOrigin
      : resolveCanonicalPublicOrigin(bootstrap?.primaryDomain);

  const descriptors: MetaDescriptor[] = [
    { title },
    { name: 'description', content: description },
  ];

  if (keywords) {
    descriptors.push({ name: 'keywords', content: keywords });
  }

  if (shouldNoindex) {
    descriptors.push({ name: 'robots', content: 'noindex, nofollow' });
  }

  const canonicalPath = buildCanonicalLocalizedPath(innerPath, currentLocale, defaultLocale);
  const canonicalUrl =
    !shouldNoindex && canonicalOrigin
      ? buildCanonicalAbsoluteUrl(canonicalOrigin, canonicalPath)
      : null;

  // 1. 仅在可索引且具备权威公网基址时输出 Canonical 与全量多语种 Alternate 声明
  if (canonicalUrl && canonicalOrigin) {
    descriptors.push({
      tagName: 'link',
      rel: 'canonical',
      href: canonicalUrl,
    });

    const targetLocales = dedupeLocales(
      input.availableLocales && input.availableLocales.length > 0
        ? input.availableLocales
        : bootstrap?.enabledLocales,
      defaultLocale,
    );

    for (const locale of targetLocales) {
      const altPath = buildCanonicalLocalizedPath(innerPath, locale, defaultLocale);
      const altHref = buildCanonicalAbsoluteUrl(canonicalOrigin, altPath);
      if (altHref) {
        descriptors.push({
          tagName: 'link',
          rel: 'alternate',
          hrefLang: locale,
          href: altHref,
        });
      }
    }

    const defaultInList = targetLocales.some(
      (loc) => loc.toLowerCase() === defaultLocale.toLowerCase(),
    );
    const xDefaultLocale = defaultInList ? defaultLocale : targetLocales[0] ?? defaultLocale;
    const xDefaultHref = buildCanonicalAbsoluteUrl(
      canonicalOrigin,
      buildCanonicalLocalizedPath(innerPath, xDefaultLocale, defaultLocale),
    );
    if (xDefaultHref) {
      descriptors.push({
        tagName: 'link',
        rel: 'alternate',
        hrefLang: 'x-default',
        href: xDefaultHref,
      });
    }
  }

  // 2. Open Graph & Twitter Card
  const ogType = input.ogType ?? 'website';
  const absoluteImageUrl =
    resolveAbsoluteAssetUrl(input.imageUrl, canonicalOrigin) ??
    resolveAbsoluteAssetUrl(bootstrap?.logoUrl, canonicalOrigin);

  descriptors.push(
    { property: 'og:type', content: ogType },
    { property: 'og:site_name', content: siteName },
    { property: 'og:title', content: title },
    { property: 'og:description', content: description },
    { property: 'og:locale', content: currentLocale.replace('-', '_') },
  );

  if (canonicalUrl) {
    descriptors.push({ property: 'og:url', content: canonicalUrl });
  }
  if (absoluteImageUrl) {
    descriptors.push({ property: 'og:image', content: absoluteImageUrl });
  }
  if (ogType === 'article') {
    const publishedIso = formatSitemapLastmod(input.publishedTime);
    const modifiedIso = formatSitemapLastmod(input.modifiedTime);
    if (publishedIso) {
      descriptors.push({ property: 'article:published_time', content: publishedIso });
    }
    if (modifiedIso) {
      descriptors.push({ property: 'article:modified_time', content: modifiedIso });
    }
  }

  descriptors.push(
    { name: 'twitter:card', content: absoluteImageUrl ? 'summary_large_image' : 'summary' },
    { name: 'twitter:title', content: title },
    { name: 'twitter:description', content: description },
  );
  if (absoluteImageUrl) {
    descriptors.push({ name: 'twitter:image', content: absoluteImageUrl });
  }

  // 3. 结构化数据 JSON-LD（由 React Router 原生 <Meta /> 自动执行 HTML 安全转义）
  if (input.jsonLd && input.jsonLd.length > 0) {
    for (const schema of input.jsonLd) {
      descriptors.push({
        'script:ld+json': schema as unknown as Record<string, never>,
      });
    }
  }

  return descriptors;
}

// ---------------------------------------------------------------------------
// 3. schema-dts 强类型 JSON-LD 工厂（覆盖全部 9 类门户页面语义）
// ---------------------------------------------------------------------------

/** 首页与品牌级 Organization Schema */
export function buildOrganizationJsonLd(params: {
  readonly bootstrap?: PortalBootstrapVO;
  readonly canonicalOrigin?: string | null;
}): WithContext<Organization> {
  const bootstrap = params.bootstrap;
  const name = bootstrap?.siteName?.trim() || BRAND_CONFIG.shortName;
  const description =
    bootstrap?.seoDescription?.trim() ||
    bootstrap?.siteTagline?.trim() ||
    BRAND_CONFIG.metaDescription;
  const logo = resolveAbsoluteAssetUrl(bootstrap?.logoUrl, params.canonicalOrigin);

  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name,
    description,
    ...(params.canonicalOrigin ? { url: params.canonicalOrigin } : {}),
    ...(logo ? { logo } : {}),
    ...(bootstrap?.contactEmail ? { email: bootstrap.contactEmail } : {}),
    ...(bootstrap?.contactPhone ? { telephone: bootstrap.contactPhone } : {}),
  };
}

/** 首页 WebSite + SearchAction Schema */
export function buildWebSiteJsonLd(params: {
  readonly bootstrap?: PortalBootstrapVO;
  readonly canonicalOrigin?: string | null;
}): WithContext<WebSite> {
  const bootstrap = params.bootstrap;
  const name = bootstrap?.siteName?.trim() || BRAND_CONFIG.shortName;
  const defaultLocale = bootstrap?.defaultLocale?.trim() || 'zh-CN';
  const currentLocale = bootstrap?.currentLocale?.trim() || defaultLocale;
  const searchPath = buildCanonicalLocalizedPath('/search', currentLocale, defaultLocale);
  const searchUrl = buildCanonicalAbsoluteUrl(params.canonicalOrigin, searchPath);

  const searchAction: WithActionConstraints<SearchAction> | undefined = searchUrl
    ? {
        '@type': 'SearchAction',
        target: `${searchUrl}?q={search_term_string}`,
        'query-input': 'required name=search_term_string',
      }
    : undefined;

  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name,
    inLanguage: currentLocale,
    ...(params.canonicalOrigin ? { url: params.canonicalOrigin } : {}),
    ...(searchAction ? { potentialAction: searchAction } : {}),
  };
}

/** 首页常见问题 FAQPage Schema */
export function buildFaqPageJsonLd(
  items: ReadonlyArray<{ readonly question: string; readonly answer: string }>,
): WithContext<FAQPage> | null {
  const validItems = items.filter(
    (item) => item.question.trim().length > 0 && item.answer.trim().length > 0,
  );
  if (validItems.length === 0) {
    return null;
  }
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: validItems.map((item) => ({
      '@type': 'Question',
      name: item.question.trim(),
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer.trim(),
      },
    })),
  };
}

/** 详情页与频道页 BreadcrumbList Schema */
export function buildBreadcrumbJsonLd(
  items: ReadonlyArray<{ readonly name: string; readonly path?: string | null }>,
  canonicalOrigin?: string | null,
): WithContext<BreadcrumbList> | null {
  const validItems = items.filter((item) => item.name.trim().length > 0);
  if (validItems.length === 0) {
    return null;
  }
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: validItems.map((item, index) => {
      const absoluteUrl =
        item.path && canonicalOrigin ? buildCanonicalAbsoluteUrl(canonicalOrigin, item.path) : null;
      return {
        '@type': 'ListItem',
        position: index + 1,
        name: item.name.trim(),
        ...(absoluteUrl ? { item: absoluteUrl } : {}),
      };
    }),
  };
}

/** 产品与方案详情 SoftwareApplication Schema */
export function buildSoftwareApplicationJsonLd(params: {
  readonly name: string;
  readonly description?: string | null;
  readonly category?: string | null;
  readonly imageUrl?: string | null;
  readonly url?: string | null;
  readonly brandName?: string | null;
}): WithContext<SoftwareApplication> {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: params.name,
    ...(params.description ? { description: params.description } : {}),
    applicationCategory: params.category?.trim() || 'BusinessApplication',
    ...(params.imageUrl ? { image: params.imageUrl } : {}),
    ...(params.url ? { url: params.url } : {}),
    ...(params.brandName
      ? {
          publisher: {
            '@type': 'Organization',
            name: params.brandName,
          },
        }
      : {}),
  };
}

/** 客户案例详情 Article Schema */
export function buildArticleJsonLd(params: {
  readonly headline: string;
  readonly description?: string | null;
  readonly imageUrl?: string | null;
  readonly url?: string | null;
  readonly datePublished?: string | null;
  readonly dateModified?: string | null;
  readonly publisherName?: string | null;
  readonly inLanguage?: string | null;
}): WithContext<Article> {
  const published = formatSitemapLastmod(params.datePublished);
  const modified = formatSitemapLastmod(params.dateModified);
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: params.headline,
    ...(params.description ? { description: params.description } : {}),
    ...(params.imageUrl ? { image: params.imageUrl } : {}),
    ...(params.url ? { url: params.url } : {}),
    ...(published ? { datePublished: published } : {}),
    ...(modified ? { dateModified: modified } : {}),
    ...(params.inLanguage ? { inLanguage: params.inLanguage } : {}),
    ...(params.publisherName
      ? { publisher: { '@type': 'Organization', name: params.publisherName } }
      : {}),
  };
}

/** 新闻与公告详情 NewsArticle Schema */
export function buildNewsArticleJsonLd(params: {
  readonly headline: string;
  readonly description?: string | null;
  readonly imageUrl?: string | null;
  readonly url?: string | null;
  readonly datePublished?: string | null;
  readonly dateModified?: string | null;
  readonly publisherName?: string | null;
  readonly inLanguage?: string | null;
}): WithContext<NewsArticle> {
  const published = formatSitemapLastmod(params.datePublished);
  const modified = formatSitemapLastmod(params.dateModified);
  return {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: params.headline,
    ...(params.description ? { description: params.description } : {}),
    ...(params.imageUrl ? { image: params.imageUrl } : {}),
    ...(params.url ? { url: params.url } : {}),
    ...(published ? { datePublished: published } : {}),
    ...(modified ? { dateModified: modified } : {}),
    ...(params.inLanguage ? { inLanguage: params.inLanguage } : {}),
    ...(params.publisherName
      ? { publisher: { '@type': 'Organization', name: params.publisherName } }
      : {}),
  };
}

/** 帮助文档详情 TechArticle Schema */
export function buildTechArticleJsonLd(params: {
  readonly headline: string;
  readonly description?: string | null;
  readonly url?: string | null;
  readonly datePublished?: string | null;
  readonly dateModified?: string | null;
  readonly publisherName?: string | null;
  readonly inLanguage?: string | null;
}): WithContext<TechArticle> {
  const published = formatSitemapLastmod(params.datePublished);
  const modified = formatSitemapLastmod(params.dateModified);
  return {
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    headline: params.headline,
    ...(params.description ? { description: params.description } : {}),
    ...(params.url ? { url: params.url } : {}),
    ...(published ? { datePublished: published } : {}),
    ...(modified ? { dateModified: modified } : {}),
    ...(params.inLanguage ? { inLanguage: params.inLanguage } : {}),
    ...(params.publisherName
      ? { publisher: { '@type': 'Organization', name: params.publisherName } }
      : {}),
  };
}

/** 频道聚合与资料下载中心 CollectionPage Schema */
export function buildCollectionPageJsonLd(params: {
  readonly name: string;
  readonly description?: string | null;
  readonly url?: string | null;
  readonly inLanguage?: string | null;
}): WithContext<CollectionPage> {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: params.name,
    ...(params.description ? { description: params.description } : {}),
    ...(params.url ? { url: params.url } : {}),
    ...(params.inLanguage ? { inLanguage: params.inLanguage } : {}),
  };
}

/** 独立营销单页 WebPage Schema */
export function buildWebPageJsonLd(params: {
  readonly name: string;
  readonly description?: string | null;
  readonly url?: string | null;
  readonly dateModified?: string | null;
  readonly inLanguage?: string | null;
}): WithContext<WebPage> {
  const modified = formatSitemapLastmod(params.dateModified);
  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: params.name,
    ...(params.description ? { description: params.description } : {}),
    ...(params.url ? { url: params.url } : {}),
    ...(modified ? { dateModified: modified } : {}),
    ...(params.inLanguage ? { inLanguage: params.inLanguage } : {}),
  };
}

/** 联系我们与预约演示 ContactPage Schema */
export function buildContactPageJsonLd(params: {
  readonly name: string;
  readonly description?: string | null;
  readonly url?: string | null;
  readonly inLanguage?: string | null;
}): WithContext<ContactPage> {
  return {
    '@context': 'https://schema.org',
    '@type': 'ContactPage',
    name: params.name,
    ...(params.description ? { description: params.description } : {}),
    ...(params.url ? { url: params.url } : {}),
    ...(params.inLanguage ? { inLanguage: params.inLanguage } : {}),
  };
}
