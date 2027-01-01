import { Search } from 'lucide-react';
import { data, Form, type HeadersArgs } from 'react-router';
import type { PageResult, PortalEntryCardVO } from '~/api/types';
import {
  PortalBreadcrumbs,
  PortalCategoryPills,
  PortalEmptyFilterState,
  PortalPagination,
  usePortalLayoutContext,
} from '~/components/PortalChannelPrimitives';
import { PortalProductCard } from '~/components/PortalEntryCards';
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
import type { Route } from './+types/products';

/**
 * 产品与解决方案频道列表路由（/products）：
 * 1. 并行发起一次无筛选 `size=50` 快照（命中三维 LRU + ETag/304 缓存）提取稳定分类胶囊，
 *    选中任意分类或翻页时不丢失其他分类按钮；
 * 2. 支持分类胶囊、关键词搜索、分页与可操作空态一键重置；
 * 3. 输出 `CollectionPage` + `BreadcrumbList` 原生转义 JSON-LD。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const PAGE_SIZE = 12;

export interface ProductsListLoaderData {
  readonly page: PageResult<PortalEntryCardVO>;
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

  const pageTitle = translatePortal(messages, 'portal.products.title', '产品与解决方案');
  const description = translatePortal(
    messages,
    'portal.products.subtitle',
    '按业务场景自由组合、平滑演进的企业级产品矩阵与行业解决方案。',
  );
  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const homePath = buildCanonicalLocalizedPath('/', currentLocale, defaultLocale);
  const pagePath = buildCanonicalLocalizedPath('/products', currentLocale, defaultLocale);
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
    innerPath: '/products',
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
    // 并行拉取主分页与无筛选 size=50 分类聚合快照（命中三维缓存 + ETag/304，保证分类胶囊稳定）
    const [page, snapshot] = await Promise.all([
      client.pageEntries({
        entryType: 'PRODUCT',
        categoryCode: activeCategory || undefined,
        keyword: keyword || undefined,
        current,
        size: PAGE_SIZE,
      }),
      client.pageEntries({
        entryType: 'PRODUCT',
        current: 1,
        size: 50,
      }),
    ]);

    const categories = extractStableCategories(snapshot.records);

    return data<ProductsListLoaderData>({
      page,
      categories,
      activeCategory,
      keyword,
    });
  } catch (err) {
    throwNormalizedPortalContentError(err, '加载产品与解决方案列表失败');
  }
}

export default function ProductsListRoute({ loaderData }: Route.ComponentProps) {
  const { scope, defaultLocale, messages } = usePortalLayoutContext();
  const { page, categories, activeCategory, keyword } = loaderData;

  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const title = translatePortal(messages, 'portal.products.title', '产品与解决方案');
  const subtitle = translatePortal(
    messages,
    'portal.products.subtitle',
    '按业务场景自由组合、平滑演进的企业级产品矩阵与行业解决方案。',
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

  const listBasePath = portalHref(scope, '/products', { defaultLocale });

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
    <div data-portal-channel="products">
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

      {/* 稳定分类胶囊与关键词检索条 */}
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
              key={`products-q-${keyword}`}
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
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {page.records.map((card) => (
              <PortalProductCard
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
