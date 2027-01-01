import { Download, FileText, Loader2, Search } from 'lucide-react';
import { useState } from 'react';
import { data, Form, type HeadersArgs } from 'react-router';
import { toast } from 'sonner';
import { PortalApiError } from '~/api/errors';
import { fetchPortalDownloadUrl, triggerSafeBrowserDownload } from '~/api/proxy-client';
import type { PageResult, PortalDownloadVO } from '~/api/types';
import {
  PortalBreadcrumbs,
  PortalCategoryPills,
  PortalEmptyFilterState,
  PortalPagination,
  usePortalLayoutContext,
} from '~/components/PortalChannelPrimitives';
import { getBuiltinPortalMessages, translatePortal, type PortalUiMessages } from '~/lib/i18n';
import {
  extractStableCategories,
  formatPortalDate,
  formatPortalFileSize,
  type PortalCategoryOption,
} from '~/lib/portal-content';
import {
  createPortalRouteClient,
  mergePortalRouteHeaders,
  parsePositivePageParam,
  throwNormalizedPortalContentError,
} from '~/lib/portal-route.server';
import { portalHref, type RouteScope } from '~/lib/route-scope';
import {
  buildBreadcrumbJsonLd,
  buildCanonicalAbsoluteUrl,
  buildCanonicalLocalizedPath,
  buildCollectionPageJsonLd,
  buildPortalMeta,
  extractPortalLayoutMatch,
  type PortalJsonLdNode,
} from '~/lib/seo';
import type { Route } from './+types/downloads';

/**
 * 公开资料下载中心路由（/downloads）：
 * 1. 并行发起无筛选 `size=50` 快照构建稳定分类胶囊，支持分类、关键词与分页筛选；
 * 2. 宽卡片展示分类/格式/体积/版本徽章、更新日期与 `tabular-nums` 等宽累计下载数；
 * 3. 点击下载经轻量同源代理客户端调 `GET /portal/downloads/:id/url`（`/s/:siteCode/**` 自动附互斥 `X-Portal-Site-Code`），
 *    经协议白名单校验后在当前页安全触发下载并立即局部刷新 `downloadCount` 与轻提示；
 * 4. 输出 `CollectionPage` + `BreadcrumbList` 原生转义 JSON-LD。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const PAGE_SIZE = 12;

export interface DownloadsListLoaderData {
  readonly page: PageResult<PortalDownloadVO>;
  readonly categories: readonly PortalCategoryOption[];
  readonly activeCategory: string;
  readonly keyword: string;
}

export function headers(args: HeadersArgs): Headers {
  return mergePortalRouteHeaders(args);
}

export function meta({ matches }: Route.MetaArgs) {
  const layout = extractPortalLayoutMatch(matches);
  const bootstrap = layout?.bootstrap;
  const canonicalOrigin = layout?.canonicalOrigin;
  const defaultLocale = bootstrap?.defaultLocale || 'zh-CN';
  const currentLocale = bootstrap?.currentLocale || layout?.scope.locale || defaultLocale;
  const messages = layout?.messages ?? getBuiltinPortalMessages(currentLocale);

  const pageTitle = translatePortal(messages, 'portal.downloads.title', '公开资料下载中心');
  const description = translatePortal(
    messages,
    'portal.downloads.subtitle',
    '免费下载架构白皮书、产品操作手册与安全合规评估文档。',
  );
  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const homePath = buildCanonicalLocalizedPath('/', currentLocale, defaultLocale);
  const pagePath = buildCanonicalLocalizedPath('/downloads', currentLocale, defaultLocale);
  const pageUrl = buildCanonicalAbsoluteUrl(canonicalOrigin, pagePath);

  const jsonLd: PortalJsonLdNode[] = [
    buildCollectionPageJsonLd({
      name: pageTitle,
      description,
      url: pageUrl,
      inLanguage: currentLocale,
    }),
  ];
  const breadcrumb = buildBreadcrumbJsonLd(
    [
      { name: homeLabel, path: homePath },
      { name: pageTitle, path: pagePath },
    ],
    canonicalOrigin,
  );
  if (breadcrumb) {
    jsonLd.push(breadcrumb);
  }

  return buildPortalMeta({
    bootstrap,
    scope: layout?.scope,
    canonicalOrigin,
    previewMode: layout?.previewMode,
    innerPath: '/downloads',
    pageTitle,
    description,
    jsonLd,
  });
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { url, client } = createPortalRouteClient({
    request,
    routeParams: params,
    context,
  });

  const activeCategory = url.searchParams.get('category')?.trim() || '';
  const keyword = url.searchParams.get('q')?.trim() || '';
  const current = parsePositivePageParam(url.searchParams.get('page'));

  try {
    const [page, snapshot] = await Promise.all([
      client.pageDownloads({
        categoryCode: activeCategory || undefined,
        keyword: keyword || undefined,
        current,
        size: PAGE_SIZE,
      }),
      client.pageDownloads({
        current: 1,
        size: 50,
      }),
    ]);

    return data<DownloadsListLoaderData>({
      page,
      categories: extractStableCategories(snapshot.records),
      activeCategory,
      keyword,
    });
  } catch (err) {
    throwNormalizedPortalContentError(err, '加载公开资料下载列表失败');
  }
}

function DownloadWideCard({
  item,
  scope,
  currentLocale,
  messages,
}: {
  readonly item: PortalDownloadVO;
  readonly scope: RouteScope;
  readonly currentLocale: string;
  readonly messages: Readonly<PortalUiMessages>;
}) {
  const [downloadCount, setDownloadCount] = useState<number>(() => Number(item.downloadCount ?? 0));
  const [loading, setLoading] = useState(false);

  const countSuffix = translatePortal(messages, 'portal.common.downloadsCount', '次下载');
  const updatedLabel = translatePortal(messages, 'portal.common.updatedAt', '更新于');
  const actionLabel = translatePortal(messages, 'portal.common.downloadAction', '立即下载');
  const loadingLabel = translatePortal(messages, 'portal.common.downloading', '获取链接中…');
  const startedMsg = translatePortal(messages, 'portal.common.downloadStarted', '已开始下载文件');
  const failedMsg = translatePortal(
    messages,
    'portal.common.downloadFailed',
    '获取下载链接失败，请稍后重试',
  );
  const updatedDate = formatPortalDate(item.updateTime);

  const handleDownload = async () => {
    if (loading) {
      return;
    }
    setLoading(true);
    try {
      const signed = await fetchPortalDownloadUrl(item.id, {
        siteCode: scope.siteCode,
        locale: currentLocale,
      });
      const triggered = triggerSafeBrowserDownload(signed.url, signed.fileName || item.fileName);
      if (!triggered) {
        toast.error(failedMsg);
        return;
      }
      const nextCount = Number(signed.downloadCount);
      setDownloadCount(Number.isFinite(nextCount) ? nextCount : downloadCount + 1);
      toast.success(startedMsg);
    } catch (err) {
      toast.error(err instanceof PortalApiError ? err.message : failedMsg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <article
      data-portal-download-item={item.id}
      className="flex flex-col justify-between gap-5 rounded-xl border border-portal-border bg-portal-surface p-5 transition-colors hover:border-portal-primary-border sm:flex-row sm:items-center sm:p-6"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {item.categoryName ? (
            <span className="inline-flex items-center rounded-md border border-portal-primary-border bg-portal-primary-soft px-2 py-0.5 font-medium text-portal-primary">
              {item.categoryName}
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1 rounded border border-portal-border bg-portal-canvas px-2 py-0.5 font-mono text-[11px] font-semibold uppercase text-portal-text-secondary">
            <FileText aria-hidden="true" className="h-3 w-3" />
            <span>{item.fileExt || 'FILE'}</span>
          </span>
          {item.versionLabel ? (
            <span className="rounded bg-portal-subtle px-2 py-0.5 font-mono text-[11px] font-medium text-portal-text-regular">
              {item.versionLabel}
            </span>
          ) : null}
          <span className="font-mono tabular-nums text-portal-text-muted">
            {formatPortalFileSize(item.fileSize)}
          </span>
        </div>

        <h2 className="mt-3 text-base font-semibold text-portal-text-primary sm:text-lg">
          {item.title}
        </h2>
        {item.summary ? (
          <p className="mt-1.5 text-sm leading-6 text-portal-text-secondary">{item.summary}</p>
        ) : null}

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-portal-text-muted">
          <span className="truncate font-mono">{item.fileName}</span>
          {updatedDate ? (
            <time dateTime={updatedDate} className="font-mono tabular-nums">
              {updatedLabel} {updatedDate}
            </time>
          ) : null}
          <span
            data-portal-download-count={item.id}
            className="font-mono font-medium tabular-nums text-portal-text-secondary"
          >
            {downloadCount} {countSuffix}
          </span>
        </div>
      </div>

      <button
        type="button"
        disabled={loading}
        data-portal-download-btn={item.id}
        onClick={handleDownload}
        className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-portal-primary px-5 text-xs font-medium text-portal-primary-ink shadow-xs transition-colors hover:bg-portal-primary-hover disabled:opacity-60"
      >
        {loading ? (
          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
        ) : (
          <Download aria-hidden="true" className="h-4 w-4" />
        )}
        <span>{loading ? loadingLabel : actionLabel}</span>
      </button>
    </article>
  );
}

export default function DownloadsListRoute({ loaderData }: Route.ComponentProps) {
  const { scope, defaultLocale, currentLocale, messages } = usePortalLayoutContext();
  const { page, categories, activeCategory, keyword } = loaderData;

  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const title = translatePortal(messages, 'portal.downloads.title', '公开资料下载中心');
  const subtitle = translatePortal(
    messages,
    'portal.downloads.subtitle',
    '免费下载架构白皮书、产品操作手册与安全合规评估文档。',
  );
  const allCategoriesLabel = translatePortal(messages, 'portal.common.allCategories', '全部分类');
  const searchPlaceholder = translatePortal(
    messages,
    'portal.common.searchPlaceholder',
    '输入关键词搜索…',
  );
  const searchAction = translatePortal(messages, 'portal.common.searchAction', '搜索');
  const resetLabel = translatePortal(messages, 'portal.common.resetFilters', '重置筛选条件');
  const emptyTitle = translatePortal(messages, 'portal.common.emptyListTitle', '暂无符合条件的内容');
  const emptyDesc = translatePortal(
    messages,
    'portal.common.emptyListDesc',
    '请尝试切换分类、修改关键词，或一键清空当前筛选条件。',
  );

  const listBasePath = portalHref(scope, '/downloads', { defaultLocale });
  const buildFilterHref = (next: { category?: string; q?: string; page?: number }) => {
    const sp = new URLSearchParams();
    const cat = next.category !== undefined ? next.category : activeCategory;
    const kw = next.q !== undefined ? next.q : keyword;
    if (cat) sp.set('category', cat);
    if (kw) sp.set('q', kw);
    if (next.page && next.page > 1) sp.set('page', String(next.page));
    const qs = sp.toString();
    return qs ? `${listBasePath}?${qs}` : listBasePath;
  };

  const hasActiveFilter = Boolean(activeCategory || keyword);

  return (
    <div data-portal-channel="downloads">
      <PortalBreadcrumbs
        items={[
          { label: homeLabel, href: portalHref(scope, '/', { defaultLocale }) },
          { label: title },
        ]}
      />

      <header className="mb-8 border-b border-portal-border pb-6">
        <h1 className="text-3xl font-bold tracking-tight text-portal-text-primary sm:text-4xl">
          {title}
        </h1>
        <p className="mt-2.5 max-w-2xl text-sm leading-6 text-portal-text-secondary sm:text-base">
          {subtitle}
        </p>
      </header>

      <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <PortalCategoryPills
          categories={categories}
          activeCode={activeCategory}
          allLabel={allCategoriesLabel}
          buildHref={(cat) => buildFilterHref({ category: cat, page: 1 })}
        />

        <Form
          method="get"
          action={listBasePath}
          className="flex w-full max-w-sm items-center gap-2"
        >
          {activeCategory ? <input type="hidden" name="category" value={activeCategory} /> : null}
          <div className="relative flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-portal-text-muted"
            />
            <input
              type="search"
              name="q"
              defaultValue={keyword}
              key={`downloads-q-${keyword}`}
              aria-label={searchPlaceholder}
              placeholder={searchPlaceholder}
              className="h-9 w-full rounded-lg border border-portal-border-strong bg-portal-surface pl-9 pr-3 text-sm text-portal-text-primary placeholder:text-portal-text-muted"
            />
          </div>
          <button
            type="submit"
            className="h-9 shrink-0 rounded-lg bg-portal-primary px-3.5 text-xs font-medium text-portal-primary-ink transition-colors hover:bg-portal-primary-hover"
          >
            {searchAction}
          </button>
        </Form>
      </div>

      {page.records.length === 0 ? (
        <PortalEmptyFilterState
          title={emptyTitle}
          description={emptyDesc}
          resetHref={hasActiveFilter ? listBasePath : undefined}
          resetLabel={hasActiveFilter ? resetLabel : undefined}
        />
      ) : (
        <>
          <div className="space-y-4">
            {page.records.map((item) => (
              <DownloadWideCard
                key={item.id}
                item={item}
                scope={scope}
                currentLocale={currentLocale}
                messages={messages}
              />
            ))}
          </div>

          <PortalPagination
            current={page.current}
            pages={page.pages}
            messages={messages}
            buildPageHref={(targetPage) => buildFilterHref({ page: targetPage })}
          />
        </>
      )}
    </div>
  );
}
