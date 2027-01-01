import { clsx } from 'clsx';
import { Search } from 'lucide-react';
import { data, Form, Link, type HeadersArgs } from 'react-router';
import type { PageResult, PortalEntryCardVO } from '~/api/types';
import {
  PortalBreadcrumbs,
  PortalCategoryPills,
  PortalEmptyFilterState,
  PortalPagination,
  usePortalLayoutContext,
} from '~/components/PortalChannelPrimitives';
import { PortalNewsCard } from '~/components/PortalEntryCards';
import { getBuiltinPortalMessages, translatePortal } from '~/lib/i18n';
import {
  extractStableCategories,
  type PortalCategoryOption,
} from '~/lib/portal-content';
import {
  createPortalRouteClient,
  mergePortalRouteHeaders,
  parsePositivePageParam,
  throwNormalizedPortalContentError,
} from '~/lib/portal-route.server';
import { portalHref } from '~/lib/route-scope';
import {
  buildBreadcrumbJsonLd,
  buildCanonicalAbsoluteUrl,
  buildCanonicalLocalizedPath,
  buildCollectionPageJsonLd,
  buildPortalMeta,
  extractPortalLayoutMatch,
  type PortalJsonLdNode,
} from '~/lib/seo';
import type { Route } from './+types/news';

/**
 * 新闻资讯与企业公告频道列表路由（/news）：
 * 1. 支持类型切换（全部 `NEWS,NOTICE` / 新闻资讯 `NEWS` / 企业公告 `NOTICE`）、稳定分类胶囊、
 *    关键词搜索、分页与可操作空态一键重置；
 * 2. 并行发起无筛选 `size=50` 快照提取稳定分类胶囊，切换类型/分类时胶囊不丢失；
 * 3. 输出 `CollectionPage` + `BreadcrumbList` 原生转义 JSON-LD。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const PAGE_SIZE = 12;

export type NewsTypeFilter = 'ALL' | 'NEWS' | 'NOTICE';

export interface NewsListLoaderData {
  readonly page: PageResult<PortalEntryCardVO>;
  readonly categories: readonly PortalCategoryOption[];
  readonly activeType: NewsTypeFilter;
  readonly activeCategory: string;
  readonly keyword: string;
}

function normalizeNewsTypeFilter(raw: string | null | undefined): NewsTypeFilter {
  const upper = raw?.trim().toUpperCase();
  if (upper === 'NEWS' || upper === 'NOTICE') {
    return upper;
  }
  return 'ALL';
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

  const pageTitle = translatePortal(messages, 'portal.news.title', '新闻与公告');
  const description = translatePortal(
    messages,
    'portal.news.subtitle',
    '了解最新产品发版、企业动态、安全通告与工程实践分享。',
  );
  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const homePath = buildCanonicalLocalizedPath('/', currentLocale, defaultLocale);
  const pagePath = buildCanonicalLocalizedPath('/news', currentLocale, defaultLocale);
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
    innerPath: '/news',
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

  const activeType = normalizeNewsTypeFilter(url.searchParams.get('type'));
  const activeCategory = url.searchParams.get('category')?.trim() || '';
  const keyword = url.searchParams.get('q')?.trim() || '';
  const current = parsePositivePageParam(url.searchParams.get('page'));
  const queryEntryType = activeType === 'ALL' ? 'NEWS,NOTICE' : activeType;

  try {
    const [page, snapshot] = await Promise.all([
      client.pageEntries({
        entryType: queryEntryType,
        categoryCode: activeCategory || undefined,
        keyword: keyword || undefined,
        current,
        size: PAGE_SIZE,
      }),
      client.pageEntries({
        entryType: 'NEWS,NOTICE',
        current: 1,
        size: 50,
      }),
    ]);

    return data<NewsListLoaderData>({
      page,
      categories: extractStableCategories(snapshot.records),
      activeType,
      activeCategory,
      keyword,
    });
  } catch (err) {
    throwNormalizedPortalContentError(err, '加载新闻与公告列表失败');
  }
}

export default function NewsListRoute({ loaderData }: Route.ComponentProps) {
  const { scope, defaultLocale, messages } = usePortalLayoutContext();
  const { page, categories, activeType, activeCategory, keyword } = loaderData;

  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const title = translatePortal(messages, 'portal.news.title', '新闻与公告');
  const subtitle = translatePortal(
    messages,
    'portal.news.subtitle',
    '了解最新产品发版、企业动态、安全通告与工程实践分享。',
  );
  const tabAll = translatePortal(messages, 'portal.news.tabAll', '全部');
  const tabNews = translatePortal(messages, 'portal.news.tabNews', '新闻资讯');
  const tabNotice = translatePortal(messages, 'portal.news.tabNotice', '企业公告');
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

  const listBasePath = portalHref(scope, '/news', { defaultLocale });

  const buildFilterHref = (next: {
    type?: NewsTypeFilter;
    category?: string;
    q?: string;
    page?: number;
  }) => {
    const sp = new URLSearchParams();
    const type = next.type !== undefined ? next.type : activeType;
    const cat = next.category !== undefined ? next.category : activeCategory;
    const kw = next.q !== undefined ? next.q : keyword;
    if (type !== 'ALL') sp.set('type', type);
    if (cat) sp.set('category', cat);
    if (kw) sp.set('q', kw);
    if (next.page && next.page > 1) sp.set('page', String(next.page));
    const qs = sp.toString();
    return qs ? `${listBasePath}?${qs}` : listBasePath;
  };

  const hasActiveFilter = Boolean(activeType !== 'ALL' || activeCategory || keyword);
  const typeTabs: ReadonlyArray<{ readonly key: NewsTypeFilter; readonly label: string }> = [
    { key: 'ALL', label: tabAll },
    { key: 'NEWS', label: tabNews },
    { key: 'NOTICE', label: tabNotice },
  ];

  return (
    <div data-portal-channel="news">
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

      {/* 类型切换与关键词检索栏 */}
      <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div role="tablist" aria-label={title} className="inline-flex rounded-lg border border-portal-border bg-portal-canvas p-1">
          {typeTabs.map((tab) => {
            const active = tab.key === activeType;
            return (
              <Link
                key={tab.key}
                role="tab"
                aria-selected={active}
                to={buildFilterHref({ type: tab.key, page: 1 })}
                className={clsx(
                  'rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors',
                  active
                    ? 'bg-portal-surface text-portal-primary shadow-2xs'
                    : 'text-portal-text-secondary hover:text-portal-text-primary',
                )}
              >
                {tab.label}
              </Link>
            );
          })}
        </div>

        <Form
          method="get"
          action={listBasePath}
          className="flex w-full max-w-sm items-center gap-2"
        >
          {activeType !== 'ALL' ? <input type="hidden" name="type" value={activeType} /> : null}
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
              key={`news-q-${keyword}`}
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

      {/* 稳定分类胶囊 */}
      {categories.length > 0 ? (
        <div className="mb-8">
          <PortalCategoryPills
            categories={categories}
            activeCode={activeCategory}
            allLabel={allCategoriesLabel}
            buildHref={(cat) => buildFilterHref({ category: cat, page: 1 })}
          />
        </div>
      ) : null}

      {page.records.length === 0 ? (
        <PortalEmptyFilterState
          title={emptyTitle}
          description={emptyDesc}
          resetHref={hasActiveFilter ? listBasePath : undefined}
          resetLabel={hasActiveFilter ? resetLabel : undefined}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {page.records.map((card) => (
              <PortalNewsCard
                key={card.id}
                card={card}
                scope={scope}
                defaultLocale={defaultLocale}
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
