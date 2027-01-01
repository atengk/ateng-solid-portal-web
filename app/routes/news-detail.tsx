import { clsx } from 'clsx';
import { Eye, Pin, Tag, User } from 'lucide-react';
import { data, type HeadersArgs } from 'react-router';
import { EXT_PORTAL_ERROR_CODES, PortalApiError } from '~/api/errors';
import type { PortalEntryDetailVO } from '~/api/types';
import {
  PortalBreadcrumbs,
  PortalPrevNextNav,
  PortalTocAside,
  usePortalLayoutContext,
} from '~/components/PortalChannelPrimitives';
import { SafeMarkdownView } from '~/components/SafeMarkdownView';
import { getBuiltinPortalMessages, translatePortal } from '~/lib/i18n';
import { compileMarkdownToSafeHast } from '~/lib/markdown.server';
import { extractNewsArticleMeta, formatPortalDate } from '~/lib/portal-content';
import {
  createPortalRouteClient,
  mergePortalRouteHeaders,
  PORTAL_NOINDEX_HEADER,
  PORTAL_PRIVATE_NO_STORE,
  throwNormalizedPortalContentError,
} from '~/lib/portal-route.server';
import { portalHref } from '~/lib/route-scope';
import { sanitizeSafeUrl, type CompiledMarkdownResult } from '~/lib/safe-hast';
import {
  buildBreadcrumbJsonLd,
  buildCanonicalAbsoluteUrl,
  buildCanonicalLocalizedPath,
  buildNewsArticleJsonLd,
  buildPortalMeta,
  extractPortalLayoutMatch,
  resolveAbsoluteAssetUrl,
  type PortalJsonLdNode,
} from '~/lib/seo';
import type { Route } from './+types/news-detail';

/**
 * 新闻资讯与企业公告统一洁净规范路径详情路由（/news/:slug，遵循子仓 ADR-0002）：
 * 1. 支持可选 `?type=NOTICE` 探测优先提示，默认优先探查 `NEWS`；
 * 2. 遇 `131010`（未找到）或**携带 `previewToken` 预览态下遇 `131018`** 时自动回探另一候选类型（`NOTICE`/`NEWS`），
 *    规避后端存在性防探测导致管理端预览公告草稿被误判为 403；若真正过期/跨租户/错配，二次探查仍返 131018 -> 403；
 * 3. 输出 `NewsArticle` + `BreadcrumbList` 原生转义 JSON-LD（Canonical 恒为洁净 `/news/:slug` 不带 `?type=`）。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export interface NewsDetailLoaderData {
  readonly entry: PortalEntryDetailVO;
  readonly compiled: CompiledMarkdownResult;
}

export function headers(args: HeadersArgs): Headers {
  return mergePortalRouteHeaders(args);
}

export function meta({ matches, loaderData }: Route.MetaArgs) {
  const layout = extractPortalLayoutMatch(matches);
  const bootstrap = layout?.bootstrap;
  const canonicalOrigin = layout?.canonicalOrigin;
  const entry = loaderData?.entry;
  const defaultLocale = bootstrap?.defaultLocale || 'zh-CN';
  const currentLocale = bootstrap?.currentLocale || layout?.scope.locale || defaultLocale;
  const messages = layout?.messages ?? getBuiltinPortalMessages(currentLocale);

  // 严格遵循 ADR-0002：Canonical 恒为洁净 /news/:slug，绝不带 ?type=
  const innerPath = entry ? `/news/${encodeURIComponent(entry.slug)}` : '/news';
  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const channelLabel = translatePortal(messages, 'portal.news.title', '新闻与公告');
  const homePath = buildCanonicalLocalizedPath('/', currentLocale, defaultLocale);
  const listPath = buildCanonicalLocalizedPath('/news', currentLocale, defaultLocale);
  const detailPath = buildCanonicalLocalizedPath(innerPath, currentLocale, defaultLocale);
  const detailUrl = buildCanonicalAbsoluteUrl(canonicalOrigin, detailPath);
  const imageUrl = resolveAbsoluteAssetUrl(entry?.coverUrl, canonicalOrigin);

  const jsonLd: PortalJsonLdNode[] = [];
  if (entry) {
    jsonLd.push(
      buildNewsArticleJsonLd({
        headline: entry.seoTitle?.trim() || entry.title,
        description: entry.seoDescription?.trim() || entry.summary,
        imageUrl,
        url: detailUrl,
        datePublished: entry.publishTime,
        dateModified: entry.updateTime,
        publisherName: bootstrap?.siteName,
        inLanguage: currentLocale,
      }),
    );
    const breadcrumb = buildBreadcrumbJsonLd(
      [
        { name: homeLabel, path: homePath },
        { name: channelLabel, path: listPath },
        { name: entry.title, path: detailPath },
      ],
      canonicalOrigin,
    );
    if (breadcrumb) {
      jsonLd.push(breadcrumb);
    }
  }

  return buildPortalMeta({
    bootstrap,
    scope: layout?.scope,
    canonicalOrigin,
    previewMode: Boolean(layout?.previewMode || entry?.previewMode),
    innerPath,
    pageTitle: entry?.title || channelLabel,
    seoTitle: entry?.seoTitle,
    description: entry?.seoDescription || entry?.summary,
    keywords: entry?.seoKeywords,
    imageUrl: entry?.coverUrl,
    ogType: 'article',
    publishedTime: entry?.publishTime,
    modifiedTime: entry?.updateTime,
    jsonLd,
  });
}

function shouldFallbackToAlternateNewsType(err: unknown, hasPreviewToken: boolean): boolean {
  if (!(err instanceof PortalApiError)) {
    return false;
  }
  if (err.code === EXT_PORTAL_ERROR_CODES.ENTRY_NOT_FOUND) {
    return true;
  }
  // 依据 ADR-0002：仅在携带 previewToken 的预览态下，首次命中 131018 时安全回探另一候选类型
  if (hasPreviewToken && err.code === EXT_PORTAL_ERROR_CODES.PREVIEW_TOKEN_INVALID) {
    return true;
  }
  return false;
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { url, previewToken, client } = createPortalRouteClient({
    request,
    routeParams: params,
    context,
  });

  const slug = params.slug?.trim();
  if (!slug) {
    throwNormalizedPortalContentError(null, '文章标识缺失');
  }

  const typeHint = url.searchParams.get('type')?.trim().toUpperCase();
  const primaryType: 'NEWS' | 'NOTICE' = typeHint === 'NOTICE' ? 'NOTICE' : 'NEWS';
  const fallbackType: 'NEWS' | 'NOTICE' = primaryType === 'NEWS' ? 'NOTICE' : 'NEWS';

  let entry: PortalEntryDetailVO;
  try {
    entry = await client.getEntryDetail(primaryType, slug);
  } catch (firstErr) {
    if (!shouldFallbackToAlternateNewsType(firstErr, Boolean(previewToken))) {
      throwNormalizedPortalContentError(firstErr, '加载新闻或公告详情失败');
    }

    try {
      entry = await client.getEntryDetail(fallbackType, slug);
    } catch (secondErr) {
      throwNormalizedPortalContentError(secondErr, '加载新闻或公告详情失败');
    }
  }

  const compiled = await compileMarkdownToSafeHast(entry.contentMd);
  const responseHeaders = new Headers();
  if (entry.previewMode || previewToken) {
    responseHeaders.set('Cache-Control', PORTAL_PRIVATE_NO_STORE);
    responseHeaders.set('X-Robots-Tag', PORTAL_NOINDEX_HEADER);
  }

  return data<NewsDetailLoaderData>({ entry, compiled }, { headers: responseHeaders });
}

export default function NewsDetailRoute({ loaderData }: Route.ComponentProps) {
  const { scope, defaultLocale, messages } = usePortalLayoutContext();
  const { entry, compiled } = loaderData;

  const isNotice = entry.entryType.trim().toUpperCase() === 'NOTICE';
  const { source, author, tags } = extractNewsArticleMeta(entry.extraI18n, entry.extra);
  const publishDate = formatPortalDate(entry.publishTime ?? entry.updateTime);
  const viewCount = Number(entry.viewCount ?? 0);
  const safeCover = sanitizeSafeUrl(entry.coverUrl, 'src');

  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const channelLabel = translatePortal(messages, 'portal.news.title', '新闻与公告');
  const typeLabel = isNotice
    ? translatePortal(messages, 'portal.home.newsTypeNotice', '企业公告')
    : translatePortal(messages, 'portal.home.newsTypeNews', '新闻资讯');
  const pinnedLabel = translatePortal(messages, 'portal.home.pinned', '置顶');
  const sourceLabel = translatePortal(messages, 'portal.news.source', '来源');
  const authorLabel = translatePortal(messages, 'portal.news.author', '作者');
  const viewsSuffix = translatePortal(messages, 'portal.common.views', '次阅读');
  const tocTitle = translatePortal(messages, 'portal.common.tocTitle', '本页目录');
  const copyLabel = translatePortal(messages, 'portal.code.copy', '复制代码');
  const copiedLabel = translatePortal(messages, 'portal.code.copied', '已复制');
  const copyFailedLabel = translatePortal(messages, 'portal.code.copyFailed', '复制失败');

  return (
    <div data-portal-detail="news" data-portal-entry-type={entry.entryType}>
      <PortalBreadcrumbs
        items={[
          { label: homeLabel, href: portalHref(scope, '/', { defaultLocale }) },
          { label: channelLabel, href: portalHref(scope, '/news', { defaultLocale }) },
          { label: entry.title },
        ]}
      />

      <header className="mb-8 rounded-2xl border border-portal-border bg-portal-surface p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={clsx(
              'inline-flex items-center rounded-md border px-2.5 py-0.5 font-medium',
              isNotice
                ? 'border-portal-primary-border bg-portal-primary-soft text-portal-primary'
                : 'border-portal-border bg-portal-canvas text-portal-text-secondary',
            )}
          >
            {typeLabel}
          </span>
          {entry.categoryName ? (
            <span className="inline-flex items-center rounded-md border border-portal-border-light bg-portal-canvas px-2.5 py-0.5 text-portal-text-muted">
              {entry.categoryName}
            </span>
          ) : null}
          {entry.isPinned === 1 ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-portal-warning-soft px-2 py-0.5 font-medium text-portal-warning">
              <Pin aria-hidden="true" className="h-3 w-3" />
              <span>{pinnedLabel}</span>
            </span>
          ) : null}
        </div>

        <h1 className="mt-4 text-3xl font-bold tracking-tight text-portal-text-primary sm:text-4xl">
          {entry.title}
        </h1>

        {entry.summary ? (
          <p className="mt-3 max-w-3xl text-base leading-7 text-portal-text-secondary">
            {entry.summary}
          </p>
        ) : null}

        {/* 来源、作者、发布时间与阅读数元信息条 */}
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-portal-border-light pt-4 text-xs text-portal-text-muted">
          {publishDate ? (
            <time dateTime={publishDate} className="font-mono tabular-nums">
              {publishDate}
            </time>
          ) : null}
          {source ? (
            <span>
              {sourceLabel}：{source}
            </span>
          ) : null}
          {author ? (
            <span className="inline-flex items-center gap-1">
              <User aria-hidden="true" className="h-3.5 w-3.5" />
              <span>
                {authorLabel}：{author}
              </span>
            </span>
          ) : null}
          {viewCount > 0 ? (
            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
              <Eye aria-hidden="true" className="h-3.5 w-3.5" />
              <span>
                {viewCount} {viewsSuffix}
              </span>
            </span>
          ) : null}
        </div>

        {tags.length > 0 ? (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-md border border-portal-border-light bg-portal-canvas px-2.5 py-0.5 text-xs text-portal-text-secondary"
              >
                <Tag aria-hidden="true" className="h-3 w-3 opacity-70" />
                <span>{tag}</span>
              </span>
            ))}
          </div>
        ) : null}

        {safeCover ? (
          <div className="mt-6 overflow-hidden rounded-xl border border-portal-border bg-portal-canvas">
            <img
              src={safeCover}
              alt={entry.title}
              loading="eager"
              fetchPriority="high"
              decoding="async"
              className="max-h-[420px] w-full object-cover"
            />
          </div>
        ) : null}
      </header>

      <div className={compiled.toc.length > 0 ? 'grid gap-8 lg:grid-cols-12' : ''}>
        <article
          className={
            compiled.toc.length > 0
              ? 'min-w-0 rounded-xl border border-portal-border bg-portal-surface p-6 sm:p-8 lg:col-span-9'
              : 'min-w-0 rounded-xl border border-portal-border bg-portal-surface p-6 sm:p-8'
          }
        >
          <SafeMarkdownView
            ast={compiled.ast}
            copyLabel={copyLabel}
            copiedLabel={copiedLabel}
            copyFailedLabel={copyFailedLabel}
          />
        </article>

        {compiled.toc.length > 0 ? (
          <div className="min-w-0 lg:col-span-3">
            <PortalTocAside toc={compiled.toc} title={tocTitle} />
          </div>
        ) : null}
      </div>

      <PortalPrevNextNav
        prevEntry={entry.prevEntry}
        nextEntry={entry.nextEntry}
        basePath="/news"
        scope={scope}
        defaultLocale={defaultLocale}
        messages={messages}
      />
    </div>
  );
}
