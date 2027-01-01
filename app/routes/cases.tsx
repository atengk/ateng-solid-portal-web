import { data, type HeadersArgs } from 'react-router';
import type { PageResult, PortalEntryCardVO } from '~/api/types';
import {
  PortalBreadcrumbs,
  PortalCategoryPills,
  PortalEmptyFilterState,
  PortalPagination,
  usePortalLayoutContext,
} from '~/components/PortalChannelPrimitives';
import { PortalCaseCard } from '~/components/PortalEntryCards';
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
import type { Route } from './+types/cases';

/**
 * 客户案例频道列表路由（/cases）：
 * 1. 并行拉取无筛选 `size=50` 快照提取稳定分类/行业胶囊，选中任意分类或翻页时不丢失其他胶囊；
 * 2. 卡片展示行业/客户名徽章、摘要与前 2 项量化成效大字；
 * 3. 输出 `CollectionPage` + `BreadcrumbList` 原生转义 JSON-LD。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const PAGE_SIZE = 12;

export interface CasesListLoaderData {
  readonly page: PageResult<PortalEntryCardVO>;
  readonly categories: readonly PortalCategoryOption[];
  readonly activeCategory: string;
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

  const pageTitle = translatePortal(messages, 'portal.cases.title', '客户案例');
  const description = translatePortal(
    messages,
    'portal.cases.subtitle',
    '来自各行业标杆客户的真实落地实践与可量化业务成效。',
  );
  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const homePath = buildCanonicalLocalizedPath('/', currentLocale, defaultLocale);
  const pagePath = buildCanonicalLocalizedPath('/cases', currentLocale, defaultLocale);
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
    innerPath: '/cases',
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
  const current = parsePositivePageParam(url.searchParams.get('page'));

  try {
    const [page, snapshot] = await Promise.all([
      client.pageEntries({
        entryType: 'CASE',
        categoryCode: activeCategory || undefined,
        current,
        size: PAGE_SIZE,
      }),
      client.pageEntries({
        entryType: 'CASE',
        current: 1,
        size: 50,
      }),
    ]);

    return data<CasesListLoaderData>({
      page,
      categories: extractStableCategories(snapshot.records),
      activeCategory,
    });
  } catch (err) {
    throwNormalizedPortalContentError(err, '加载客户案例列表失败');
  }
}

export default function CasesListRoute({ loaderData }: Route.ComponentProps) {
  const { scope, defaultLocale, messages } = usePortalLayoutContext();
  const { page, categories, activeCategory } = loaderData;

  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const title = translatePortal(messages, 'portal.cases.title', '客户案例');
  const subtitle = translatePortal(
    messages,
    'portal.cases.subtitle',
    '来自各行业标杆客户的真实落地实践与可量化业务成效。',
  );
  const allCategoriesLabel = translatePortal(messages, 'portal.common.allCategories', '全部分类');
  const resetLabel = translatePortal(messages, 'portal.common.resetFilters', '重置筛选条件');
  const emptyTitle = translatePortal(messages, 'portal.common.emptyListTitle', '暂无符合条件的内容');
  const emptyDesc = translatePortal(
    messages,
    'portal.common.emptyListDesc',
    '请尝试切换分类、修改关键词，或一键清空当前筛选条件。',
  );

  const listBasePath = portalHref(scope, '/cases', { defaultLocale });

  const buildFilterHref = (next: { category?: string; page?: number }) => {
    const sp = new URLSearchParams();
    const cat = next.category !== undefined ? next.category : activeCategory;
    if (cat) sp.set('category', cat);
    if (next.page && next.page > 1) sp.set('page', String(next.page));
    const qs = sp.toString();
    return qs ? `${listBasePath}?${qs}` : listBasePath;
  };

  return (
    <div data-portal-channel="cases">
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

      <div className="mb-8">
        <PortalCategoryPills
          categories={categories}
          activeCode={activeCategory}
          allLabel={allCategoriesLabel}
          buildHref={(cat) => buildFilterHref({ category: cat, page: 1 })}
        />
      </div>

      {page.records.length === 0 ? (
        <PortalEmptyFilterState
          title={emptyTitle}
          description={emptyDesc}
          resetHref={activeCategory ? listBasePath : undefined}
          resetLabel={activeCategory ? resetLabel : undefined}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {page.records.map((card) => (
              <PortalCaseCard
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
