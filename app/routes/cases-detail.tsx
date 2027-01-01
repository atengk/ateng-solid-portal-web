import { Building2, MessageSquare } from 'lucide-react';
import { data, Link, type HeadersArgs } from 'react-router';
import type { PortalEntryDetailVO } from '~/api/types';
import {
  PortalBreadcrumbs,
  PortalPrevNextNav,
  PortalTocAside,
  usePortalLayoutContext,
} from '~/components/PortalChannelPrimitives';
import { PortalProductCard } from '~/components/PortalEntryCards';
import { SafeMarkdownView } from '~/components/SafeMarkdownView';
import { getBuiltinPortalMessages, translatePortal } from '~/lib/i18n';
import { compileMarkdownToSafeHast } from '~/lib/markdown.server';
import {
  asPlainRecord,
  extractLocalizedKeyValuePairs,
  formatPortalDate,
  readTrimmedString,
} from '~/lib/portal-content';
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
  buildArticleJsonLd,
  buildBreadcrumbJsonLd,
  buildCanonicalAbsoluteUrl,
  buildCanonicalLocalizedPath,
  buildPortalMeta,
  extractPortalLayoutMatch,
  resolveAbsoluteAssetUrl,
  type PortalJsonLdNode,
} from '~/lib/seo';
import type { Route } from './+types/cases-detail';

/**
 * 客户案例详情路由（/cases/:slug）：
 * 1. 单次消费 `GET /portal/entries/CASE/:slug`，服务端预编译安全 Markdown；
 * 2. 呈现客户名称（兼容 `clientName`/`companyName`）、所属行业、顶部量化成效指标大卡（`tabular-nums`）、
 *    挑战与方案正文、关联采用产品回链、主咨询 CTA 与上下篇；
 * 3. 支持 `ENTRY` 草稿预览并输出 `Article` + `BreadcrumbList` 原生转义 JSON-LD。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export interface CaseDetailLoaderData {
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

  const innerPath = entry ? `/cases/${encodeURIComponent(entry.slug)}` : '/cases';
  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const channelLabel = translatePortal(messages, 'portal.cases.title', '客户案例');
  const homePath = buildCanonicalLocalizedPath('/', currentLocale, defaultLocale);
  const listPath = buildCanonicalLocalizedPath('/cases', currentLocale, defaultLocale);
  const detailPath = buildCanonicalLocalizedPath(innerPath, currentLocale, defaultLocale);
  const detailUrl = buildCanonicalAbsoluteUrl(canonicalOrigin, detailPath);
  const imageUrl = resolveAbsoluteAssetUrl(entry?.coverUrl, canonicalOrigin);

  const jsonLd: PortalJsonLdNode[] = [];
  if (entry) {
    jsonLd.push(
      buildArticleJsonLd({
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

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { previewToken, client } = createPortalRouteClient({
    request,
    routeParams: params,
    context,
  });

  const slug = params.slug?.trim();
  if (!slug) {
    throwNormalizedPortalContentError(null, '案例标识缺失');
  }

  try {
    const entry = await client.getEntryDetail('CASE', slug);
    const compiled = await compileMarkdownToSafeHast(entry.contentMd);
    const responseHeaders = new Headers();
    if (entry.previewMode || previewToken) {
      responseHeaders.set('Cache-Control', PORTAL_PRIVATE_NO_STORE);
      responseHeaders.set('X-Robots-Tag', PORTAL_NOINDEX_HEADER);
    }
    return data<CaseDetailLoaderData>({ entry, compiled }, { headers: responseHeaders });
  } catch (err) {
    throwNormalizedPortalContentError(err, '加载客户案例详情失败');
  }
}

export default function CaseDetailRoute({ loaderData }: Route.ComponentProps) {
  const { layout, scope, defaultLocale, messages } = usePortalLayoutContext();
  const { entry, compiled } = loaderData;

  const extraI18n = asPlainRecord(entry.extraI18n);
  const extra = asPlainRecord(entry.extra);
  const clientName = readTrimmedString(
    extraI18n.clientName ?? extraI18n.companyName ?? extra.clientName ?? extra.companyName,
  );
  const industry = readTrimmedString(extraI18n.industry ?? extra.industry ?? entry.categoryName);
  const metrics = extractLocalizedKeyValuePairs(extraI18n.metrics ?? extra.metrics);
  const safeCover = sanitizeSafeUrl(entry.coverUrl, 'src');
  const publishDate = formatPortalDate(entry.publishTime ?? entry.updateTime);

  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const channelLabel = translatePortal(messages, 'portal.cases.title', '客户案例');
  const metricsTitle = translatePortal(messages, 'portal.cases.metricsTitle', '核心量化成效');
  const relatedProductsTitle = translatePortal(
    messages,
    'portal.cases.relatedProducts',
    '采用的方案与产品',
  );
  const consultAction = translatePortal(messages, 'portal.cases.consultAction', '预约同款方案演示');
  const tocTitle = translatePortal(messages, 'portal.common.tocTitle', '本页目录');
  const copyLabel = translatePortal(messages, 'portal.code.copy', '复制代码');
  const copiedLabel = translatePortal(messages, 'portal.code.copied', '已复制');
  const copyFailedLabel = translatePortal(messages, 'portal.code.copyFailed', '复制失败');

  const leadEnabled = layout?.bootstrap.leadEnabled !== false;
  const primaryProductSlug = entry.relatedProducts[0]?.slug;
  const consultHref = portalHref(
    scope,
    primaryProductSlug
      ? `/contact?product=${encodeURIComponent(primaryProductSlug)}&type=DEMO`
      : '/contact?type=DEMO',
    { defaultLocale },
  );

  return (
    <div data-portal-detail="case">
      <PortalBreadcrumbs
        items={[
          { label: homeLabel, href: portalHref(scope, '/', { defaultLocale }) },
          { label: channelLabel, href: portalHref(scope, '/cases', { defaultLocale }) },
          { label: entry.title },
        ]}
      />

      <header className="mb-8 rounded-2xl border border-portal-border bg-portal-surface p-6 sm:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              {industry ? (
                <span className="inline-flex items-center rounded-md border border-portal-primary-border bg-portal-primary-soft px-2.5 py-0.5 font-medium text-portal-primary">
                  {industry}
                </span>
              ) : null}
              {clientName ? (
                <span className="inline-flex items-center gap-1 font-medium text-portal-text-secondary">
                  <Building2 aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>{clientName}</span>
                </span>
              ) : null}
              {publishDate ? (
                <time dateTime={publishDate} className="font-mono text-portal-text-muted">
                  {publishDate}
                </time>
              ) : null}
            </div>

            <h1 className="mt-3 text-3xl font-bold tracking-tight text-portal-text-primary sm:text-4xl">
              {entry.title}
            </h1>
            {entry.summary ? (
              <p className="mt-3 text-base leading-7 text-portal-text-secondary">{entry.summary}</p>
            ) : null}
          </div>

          {leadEnabled ? (
            <div className="shrink-0">
              <Link
                to={consultHref}
                className="inline-flex items-center gap-2 rounded-lg bg-portal-primary px-5 py-2.5 text-sm font-medium text-portal-primary-ink shadow-xs transition-colors hover:bg-portal-primary-hover"
              >
                <MessageSquare aria-hidden="true" className="h-4 w-4" />
                <span>{consultAction}</span>
              </Link>
            </div>
          ) : null}
        </div>

        {/* 顶部量化成效指标大卡 */}
        {metrics.length > 0 ? (
          <div className="mt-8 border-t border-portal-border-light pt-6">
            <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-portal-text-muted">
              {metricsTitle}
            </p>
            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {metrics.map((metric, idx) => (
                <div
                  key={`${metric.label}-${idx}`}
                  className="rounded-xl border border-portal-border bg-portal-canvas px-5 py-4"
                >
                  <dd className="font-mono text-2xl font-bold tabular-nums text-portal-primary sm:text-3xl">
                    {metric.value}
                  </dd>
                  <dt className="mt-1 text-xs font-medium text-portal-text-secondary">
                    {metric.label}
                  </dt>
                </div>
              ))}
            </dl>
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

      {/* 关联采用产品回链 */}
      {entry.relatedProducts.length > 0 ? (
        <section className="mt-12" aria-labelledby="case-related-products">
          <h2
            id="case-related-products"
            className="mb-5 text-xl font-semibold text-portal-text-primary"
          >
            {relatedProductsTitle}
          </h2>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {entry.relatedProducts.map((card) => (
              <PortalProductCard
                key={card.id}
                card={card}
                scope={scope}
                defaultLocale={defaultLocale}
                messages={messages}
              />
            ))}
          </div>
        </section>
      ) : null}

      <PortalPrevNextNav
        prevEntry={entry.prevEntry}
        nextEntry={entry.nextEntry}
        basePath="/cases"
        scope={scope}
        defaultLocale={defaultLocale}
        messages={messages}
      />
    </div>
  );
}
