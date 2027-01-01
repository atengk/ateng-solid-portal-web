import { data, type HeadersArgs } from 'react-router';
import type { PortalEntryDetailVO } from '~/api/types';
import {
  PortalBreadcrumbs,
  PortalTocAside,
  usePortalLayoutContext,
} from '~/components/PortalChannelPrimitives';
import { SafeMarkdownView } from '~/components/SafeMarkdownView';
import { getBuiltinPortalMessages, translatePortal } from '~/lib/i18n';
import { compileMarkdownToSafeHast } from '~/lib/markdown.server';
import { formatPortalDate } from '~/lib/portal-content';
import {
  createPortalRouteClient,
  mergePortalRouteHeaders,
  PORTAL_NOINDEX_HEADER,
  PORTAL_PRIVATE_NO_STORE,
  throwNormalizedPortalContentError,
} from '~/lib/portal-route.server';
import { portalHref } from '~/lib/route-scope';
import type { CompiledMarkdownResult } from '~/lib/safe-hast';
import {
  buildBreadcrumbJsonLd,
  buildCanonicalAbsoluteUrl,
  buildCanonicalLocalizedPath,
  buildPortalMeta,
  buildWebPageJsonLd,
  extractPortalLayoutMatch,
  type PortalJsonLdNode,
} from '~/lib/seo';
import type { Route } from './+types/pages-detail';

/**
 * 品牌自定义单页路由（/pages/:slug，如关于我们、隐私政策、服务条款）：
 * 1. 消费 `GET /portal/pages/:slug` 并服务端预编译安全 Markdown；
 * 2. 呈现清爽单栏（带可选页内目录 TOC 与更新时间），支持 `ENTRY` 草稿预览；
 * 3. 输出 `WebPage` + `BreadcrumbList` 原生转义 JSON-LD。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export interface PageDetailLoaderData {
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

  const innerPath = entry ? `/pages/${encodeURIComponent(entry.slug)}` : '/';
  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const homePath = buildCanonicalLocalizedPath('/', currentLocale, defaultLocale);
  const pagePath = buildCanonicalLocalizedPath(innerPath, currentLocale, defaultLocale);
  const pageUrl = buildCanonicalAbsoluteUrl(canonicalOrigin, pagePath);

  const jsonLd: PortalJsonLdNode[] = [];
  if (entry) {
    jsonLd.push(
      buildWebPageJsonLd({
        name: entry.seoTitle?.trim() || entry.title,
        description: entry.seoDescription?.trim() || entry.summary,
        url: pageUrl,
        dateModified: entry.updateTime ?? entry.publishTime,
        inLanguage: currentLocale,
      }),
    );
    const breadcrumb = buildBreadcrumbJsonLd(
      [
        { name: homeLabel, path: homePath },
        { name: entry.title, path: pagePath },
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
    pageTitle: entry?.title,
    seoTitle: entry?.seoTitle,
    description: entry?.seoDescription || entry?.summary,
    keywords: entry?.seoKeywords,
    imageUrl: entry?.coverUrl,
    ogType: 'website',
    jsonLd,
  });
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { previewToken, client } = createPortalRouteClient({
    request,
    routeParams: params,
    context,
  });

  const slug = params.slug?.trim();
  if (!slug) {
    throwNormalizedPortalContentError(null, '单页标识缺失');
  }

  try {
    const entry = await client.getPageBySlug(slug);
    const compiled = await compileMarkdownToSafeHast(entry.contentMd);
    const responseHeaders = new Headers();
    if (entry.previewMode || previewToken) {
      responseHeaders.set('Cache-Control', PORTAL_PRIVATE_NO_STORE);
      responseHeaders.set('X-Robots-Tag', PORTAL_NOINDEX_HEADER);
    }
    return data<PageDetailLoaderData>({ entry, compiled }, { headers: responseHeaders });
  } catch (err) {
    throwNormalizedPortalContentError(err, '加载单页内容失败');
  }
}

export default function PageDetailRoute({ loaderData }: Route.ComponentProps) {
  const { scope, defaultLocale, messages } = usePortalLayoutContext();
  const { entry, compiled } = loaderData;

  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const updatedLabel = translatePortal(messages, 'portal.common.updatedAt', '更新于');
  const tocTitle = translatePortal(messages, 'portal.common.tocTitle', '本页目录');
  const copyLabel = translatePortal(messages, 'portal.code.copy', '复制代码');
  const copiedLabel = translatePortal(messages, 'portal.code.copied', '已复制');
  const copyFailedLabel = translatePortal(messages, 'portal.code.copyFailed', '复制失败');
  const updatedDate = formatPortalDate(entry.updateTime ?? entry.publishTime);

  return (
    <div data-portal-detail="page" className="mx-auto max-w-5xl">
      <PortalBreadcrumbs
        items={[
          { label: homeLabel, href: portalHref(scope, '/', { defaultLocale }) },
          { label: entry.title },
        ]}
      />

      <header className="mb-8 border-b border-portal-border pb-6">
        <h1 className="text-3xl font-bold tracking-tight text-portal-text-primary sm:text-4xl">
          {entry.title}
        </h1>
        {entry.summary ? (
          <p className="mt-3 max-w-3xl text-base leading-7 text-portal-text-secondary">
            {entry.summary}
          </p>
        ) : null}
        {updatedDate ? (
          <p className="mt-3 font-mono text-xs text-portal-text-muted">
            {updatedLabel} {updatedDate}
          </p>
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
    </div>
  );
}
