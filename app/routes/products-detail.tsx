import { MessageSquare } from 'lucide-react';
import { data, Link, type HeadersArgs } from 'react-router';
import type { PortalEntryDetailVO } from '~/api/types';
import {
  PortalBreadcrumbs,
  PortalPrevNextNav,
  PortalRelatedDownloadCard,
  PortalTocAside,
  usePortalLayoutContext,
} from '~/components/PortalChannelPrimitives';
import { PortalCaseCard } from '~/components/PortalEntryCards';
import { SafeMarkdownView } from '~/components/SafeMarkdownView';
import { getBuiltinPortalMessages, translatePortal } from '~/lib/i18n';
import { compileMarkdownToSafeHast } from '~/lib/markdown.server';
import { extractProductSpecs, formatPortalDate } from '~/lib/portal-content';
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
  buildPortalMeta,
  buildSoftwareApplicationJsonLd,
  extractPortalLayoutMatch,
  resolveAbsoluteAssetUrl,
  type PortalJsonLdNode,
} from '~/lib/seo';
import type { Route } from './+types/products-detail';

/**
 * 产品与解决方案详情路由（/products/:slug）：
 * 1. 单次调用 `GET /portal/entries/PRODUCT/:slug`（零瀑布流），服务端编译安全 Markdown；
 * 2. 渲染本地化规格参数表（兼容 `label`/`name`/`key`）、安全正文、关联客户案例、
 *    关联公开资料即时下载卡片、「咨询此方案」带 `?product=:slug` 跳留资页与上下篇；
 * 3. 支持 `ENTRY` 草稿预览并输出 `SoftwareApplication` + `BreadcrumbList` 原生转义 JSON-LD。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export interface ProductDetailLoaderData {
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

  const innerPath = entry ? `/products/${encodeURIComponent(entry.slug)}` : '/products';
  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const channelLabel = translatePortal(messages, 'portal.products.title', '产品与解决方案');
  const homePath = buildCanonicalLocalizedPath('/', currentLocale, defaultLocale);
  const listPath = buildCanonicalLocalizedPath('/products', currentLocale, defaultLocale);
  const detailPath = buildCanonicalLocalizedPath(innerPath, currentLocale, defaultLocale);
  const detailUrl = buildCanonicalAbsoluteUrl(canonicalOrigin, detailPath);
  const imageUrl = resolveAbsoluteAssetUrl(entry?.coverUrl, canonicalOrigin);

  const jsonLd: PortalJsonLdNode[] = [];
  if (entry) {
    jsonLd.push(
      buildSoftwareApplicationJsonLd({
        name: entry.seoTitle?.trim() || entry.title,
        description: entry.seoDescription?.trim() || entry.summary,
        category: entry.categoryName,
        imageUrl,
        url: detailUrl,
        brandName: bootstrap?.siteName,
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
    throwNormalizedPortalContentError(null, '产品标识缺失');
  }

  try {
    const entry = await client.getEntryDetail('PRODUCT', slug);
    const compiled = await compileMarkdownToSafeHast(entry.contentMd);
    const responseHeaders = new Headers();
    if (entry.previewMode || previewToken) {
      responseHeaders.set('Cache-Control', PORTAL_PRIVATE_NO_STORE);
      responseHeaders.set('X-Robots-Tag', PORTAL_NOINDEX_HEADER);
    }
    return data<ProductDetailLoaderData>({ entry, compiled }, { headers: responseHeaders });
  } catch (err) {
    throwNormalizedPortalContentError(err, '加载产品详情失败');
  }
}

export default function ProductDetailRoute({ loaderData }: Route.ComponentProps) {
  const { layout, scope, defaultLocale, currentLocale, messages } = usePortalLayoutContext();
  const { entry, compiled } = loaderData;

  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const channelLabel = translatePortal(messages, 'portal.products.title', '产品与解决方案');
  const specsTitle = translatePortal(messages, 'portal.products.specsTitle', '核心规格与技术参数');
  const relatedCasesTitle = translatePortal(messages, 'portal.products.relatedCases', '关联客户案例');
  const relatedDownloadsTitle = translatePortal(
    messages,
    'portal.products.relatedDownloads',
    '相关资料下载',
  );
  const consultAction = translatePortal(messages, 'portal.products.consultAction', '咨询此方案');
  const tocTitle = translatePortal(messages, 'portal.common.tocTitle', '本页目录');
  const updatedLabel = translatePortal(messages, 'portal.common.updatedAt', '更新于');
  const copyLabel = translatePortal(messages, 'portal.code.copy', '复制代码');
  const copiedLabel = translatePortal(messages, 'portal.code.copied', '已复制');
  const copyFailedLabel = translatePortal(messages, 'portal.code.copyFailed', '复制失败');

  const specs = extractProductSpecs(entry.extraI18n, entry.extra);
  const safeCover = sanitizeSafeUrl(entry.coverUrl, 'src');
  const updatedDate = formatPortalDate(entry.updateTime ?? entry.publishTime);
  const consultHref = portalHref(
    scope,
    `/contact?product=${encodeURIComponent(entry.slug)}&type=DEMO`,
    { defaultLocale },
  );
  const leadEnabled = layout?.bootstrap.leadEnabled !== false;

  return (
    <div data-portal-detail="product">
      <PortalBreadcrumbs
        items={[
          { label: homeLabel, href: portalHref(scope, '/', { defaultLocale }) },
          { label: channelLabel, href: portalHref(scope, '/products', { defaultLocale }) },
          { label: entry.title },
        ]}
      />

      {/* 产品头部概览与咨询转化主 CTA */}
      <header className="mb-8 rounded-2xl border border-portal-border bg-portal-surface p-6 sm:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {entry.categoryName ? (
                <span className="inline-flex items-center rounded-md border border-portal-primary-border bg-portal-primary-soft px-2.5 py-0.5 font-medium text-portal-primary">
                  {entry.categoryName}
                </span>
              ) : null}
              {updatedDate ? (
                <time dateTime={updatedDate} className="font-mono text-portal-text-muted">
                  {updatedLabel} {updatedDate}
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
                data-portal-product-consult="true"
                className="inline-flex items-center gap-2 rounded-lg bg-portal-primary px-5 py-2.5 text-sm font-medium text-portal-primary-ink shadow-xs transition-colors hover:bg-portal-primary-hover"
              >
                <MessageSquare aria-hidden="true" className="h-4 w-4" />
                <span>{consultAction}</span>
              </Link>
            </div>
          ) : null}
        </div>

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

      {/* 本地化规格参数表 */}
      {specs.length > 0 ? (
        <section className="mb-10" aria-labelledby="product-specs-heading">
          <h2
            id="product-specs-heading"
            className="mb-4 text-lg font-semibold text-portal-text-primary"
          >
            {specsTitle}
          </h2>
          <div className="overflow-x-auto rounded-xl border border-portal-border bg-portal-surface">
            <table className="w-full border-collapse text-left text-sm">
              <tbody>
                {specs.map((spec, idx) => (
                  <tr
                    key={`${spec.label}-${idx}`}
                    className="border-b border-portal-border-light last:border-b-0"
                  >
                    <th
                      scope="row"
                      className="w-1/3 min-w-[140px] bg-portal-canvas px-4 py-3 font-medium text-portal-text-secondary"
                    >
                      {spec.label}
                    </th>
                    <td className="px-4 py-3 text-portal-text-primary">{spec.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* 正文安全渲染与可选粘性目录 */}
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

      {/* 关联客户案例 */}
      {entry.relatedCases.length > 0 ? (
        <section className="mt-12" aria-labelledby="product-related-cases">
          <h2
            id="product-related-cases"
            className="mb-5 text-xl font-semibold text-portal-text-primary"
          >
            {relatedCasesTitle}
          </h2>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {entry.relatedCases.map((card) => (
              <PortalCaseCard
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

      {/* 关联公开资料即时下载 */}
      {entry.relatedDownloads.length > 0 ? (
        <section className="mt-12" aria-labelledby="product-related-downloads">
          <h2
            id="product-related-downloads"
            className="mb-5 text-xl font-semibold text-portal-text-primary"
          >
            {relatedDownloadsTitle}
          </h2>
          <div className="space-y-3">
            {entry.relatedDownloads.map((item) => (
              <PortalRelatedDownloadCard
                key={item.id}
                item={item}
                scope={scope}
                currentLocale={currentLocale}
                messages={messages}
              />
            ))}
          </div>
        </section>
      ) : null}

      <PortalPrevNextNav
        prevEntry={entry.prevEntry}
        nextEntry={entry.nextEntry}
        basePath="/products"
        scope={scope}
        defaultLocale={defaultLocale}
        messages={messages}
      />
    </div>
  );
}
