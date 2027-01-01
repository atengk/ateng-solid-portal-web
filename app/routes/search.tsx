import { clsx } from 'clsx';
import { ArrowRight, Search } from 'lucide-react';
import { data, Form, Link, type HeadersArgs } from 'react-router';
import type { PageResult, PortalSearchHitVO } from '~/api/types';
import {
  HighlightedSnippet,
  PortalBreadcrumbs,
  PortalEmptyFilterState,
  PortalPagination,
  usePortalLayoutContext,
} from '~/components/PortalChannelPrimitives';
import { getBuiltinPortalMessages, translatePortal, type PortalUiMessages } from '~/lib/i18n';
import { formatPortalDate } from '~/lib/portal-content';
import {
  createPortalRouteClient,
  mergePortalRouteHeaders,
  parsePositivePageParam,
  PORTAL_NOINDEX_HEADER,
  PORTAL_PRIVATE_NO_STORE,
  throwNormalizedPortalContentError,
} from '~/lib/portal-route.server';
import { portalHref } from '~/lib/route-scope';
import {
  buildPortalMeta,
  extractPortalLayoutMatch,
  mapPortalEntryTypeToPath,
} from '~/lib/seo';
import type { Route } from './+types/search';

/**
 * 跨 5 类公开内容站内全文检索频道（/search）：
 * 1. 消费 `GET /portal/search` 跨 `PRODUCT`/`CASE`/`NEWS`/`NOTICE`/`DOC` 检索，支持 `?q=`、`?type=`、`?page=`；
 * 2. 对标题与纯文本 `snippet` 使用纯 React 节点切片高亮命中关键词（零 `dangerouslySetInnerHTML`）；
 * 3. 路由响应头强制输出 `Cache-Control: private, no-store` 与 `X-Robots-Tag: noindex, nofollow`，
 *    `<head>` 输出 `noindex, nofollow` 且不输出 Canonical 或索引型 JSON-LD。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const PAGE_SIZE = 12;

export type SearchTypeFilter = 'ALL' | 'PRODUCT' | 'CASE' | 'NEWS' | 'NOTICE' | 'DOC';

const ALLOWED_SEARCH_TYPES: ReadonlySet<string> = new Set([
  'PRODUCT',
  'CASE',
  'NEWS',
  'NOTICE',
  'DOC',
]);

export interface SearchRouteLoaderData {
  readonly keyword: string;
  readonly activeType: SearchTypeFilter;
  readonly page: PageResult<PortalSearchHitVO>;
}

function normalizeSearchType(raw: string | null | undefined): SearchTypeFilter {
  const upper = raw?.trim().toUpperCase();
  if (upper && ALLOWED_SEARCH_TYPES.has(upper)) {
    return upper as SearchTypeFilter;
  }
  return 'ALL';
}

function resolveHitTypeLabel(entryType: string, messages: Readonly<PortalUiMessages>): string {
  switch (entryType.trim().toUpperCase()) {
    case 'PRODUCT':
      return translatePortal(messages, 'portal.search.typeProduct', '产品与方案');
    case 'CASE':
      return translatePortal(messages, 'portal.search.typeCase', '客户案例');
    case 'NEWS':
      return translatePortal(messages, 'portal.search.typeNews', '新闻资讯');
    case 'NOTICE':
      return translatePortal(messages, 'portal.search.typeNotice', '企业公告');
    case 'DOC':
      return translatePortal(messages, 'portal.search.typeDoc', '帮助文档');
    default:
      return entryType;
  }
}

export function headers(args: HeadersArgs): Headers {
  const merged = mergePortalRouteHeaders(args);
  // 站内检索页强制禁止公共缓存与搜索引擎收录，防范缓存键爆破与垃圾搜索结果收录
  merged.set('Cache-Control', PORTAL_PRIVATE_NO_STORE);
  merged.set('X-Robots-Tag', PORTAL_NOINDEX_HEADER);
  return merged;
}

export function meta({ matches, loaderData }: Route.MetaArgs) {
  const layout = extractPortalLayoutMatch(matches);
  const bootstrap = layout?.bootstrap;
  const currentLocale =
    bootstrap?.currentLocale || layout?.scope.locale || bootstrap?.defaultLocale || 'zh-CN';
  const messages = layout?.messages ?? getBuiltinPortalMessages(currentLocale);

  const baseTitle = translatePortal(messages, 'portal.search.title', '站内全文检索');
  const keyword = loaderData?.keyword?.trim();
  const pageTitle = keyword ? `${keyword} - ${baseTitle}` : baseTitle;
  const description = translatePortal(
    messages,
    'portal.search.subtitle',
    '跨产品方案、客户案例、新闻资讯、企业公告与帮助文档一站式检索。',
  );

  // /search 强制 noindex，省略 Canonical 且不输出索引型 JSON-LD
  return buildPortalMeta({
    bootstrap,
    scope: layout?.scope,
    canonicalOrigin: null,
    previewMode: layout?.previewMode,
    innerPath: '/search',
    pageTitle,
    description,
    noindex: true,
  });
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { url, client } = createPortalRouteClient({
    request,
    routeParams: params,
    context,
  });

  const keyword = url.searchParams.get('q')?.trim().slice(0, 64) || '';
  const activeType = normalizeSearchType(url.searchParams.get('type'));
  const current = parsePositivePageParam(url.searchParams.get('page'));

  const responseHeaders = {
    'Cache-Control': PORTAL_PRIVATE_NO_STORE,
    'X-Robots-Tag': PORTAL_NOINDEX_HEADER,
  };

  if (!keyword) {
    return data<SearchRouteLoaderData>(
      {
        keyword: '',
        activeType,
        page: { records: [], total: 0, size: PAGE_SIZE, current: 1, pages: 0 },
      },
      { headers: responseHeaders },
    );
  }

  try {
    const page = await client.search({
      keyword,
      entryType: activeType === 'ALL' ? undefined : activeType,
      current,
      size: PAGE_SIZE,
    });
    return data<SearchRouteLoaderData>(
      { keyword, activeType, page },
      { headers: responseHeaders },
    );
  } catch (err) {
    throwNormalizedPortalContentError(err, '执行站内全文检索失败');
  }
}

export default function SearchRoute({ loaderData }: Route.ComponentProps) {
  const { scope, defaultLocale, messages } = usePortalLayoutContext();
  const { keyword, activeType, page } = loaderData;

  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const title = translatePortal(messages, 'portal.search.title', '站内全文检索');
  const subtitle = translatePortal(
    messages,
    'portal.search.subtitle',
    '跨产品方案、客户案例、新闻资讯、企业公告与帮助文档一站式检索。',
  );
  const placeholder = translatePortal(
    messages,
    'portal.search.placeholder',
    '输入产品名称、行业案例、公告或文档关键词…',
  );
  const searchAction = translatePortal(messages, 'portal.common.searchAction', '搜索');
  const promptTitle = translatePortal(messages, 'portal.search.promptTitle', '请输入关键词开始检索');
  const promptDesc = translatePortal(
    messages,
    'portal.search.promptDesc',
    '支持在产品、案例、新闻、公告与帮助文档中快速定位所需内容。',
  );
  const noResultsTitle = translatePortal(messages, 'portal.search.noResultsTitle', '未找到匹配内容');
  const noResultsDesc = translatePortal(
    messages,
    'portal.search.noResultsDesc',
    '换个关键词或切换至「全部」类型重试。',
  );
  const resetLabel = translatePortal(messages, 'portal.common.resetFilters', '重置筛选条件');
  const totalPrefix = translatePortal(messages, 'portal.search.totalPrefix', '共找到');
  const totalSuffix = translatePortal(messages, 'portal.search.totalSuffix', '条相关结果');
  const readDetailLabel = translatePortal(messages, 'portal.home.readDetail', '查看详情');

  const searchBasePath = portalHref(scope, '/search', { defaultLocale });

  const buildSearchHref = (next: { q?: string; type?: SearchTypeFilter; page?: number }) => {
    const sp = new URLSearchParams();
    const q = next.q !== undefined ? next.q : keyword;
    const type = next.type !== undefined ? next.type : activeType;
    if (q) sp.set('q', q);
    if (type !== 'ALL') sp.set('type', type);
    if (next.page && next.page > 1) sp.set('page', String(next.page));
    const qs = sp.toString();
    return qs ? `${searchBasePath}?${qs}` : searchBasePath;
  };

  const tabs: ReadonlyArray<{ readonly key: SearchTypeFilter; readonly label: string }> = [
    { key: 'ALL', label: translatePortal(messages, 'portal.search.typeAll', '全部') },
    { key: 'PRODUCT', label: translatePortal(messages, 'portal.search.typeProduct', '产品与方案') },
    { key: 'CASE', label: translatePortal(messages, 'portal.search.typeCase', '客户案例') },
    { key: 'NEWS', label: translatePortal(messages, 'portal.search.typeNews', '新闻资讯') },
    { key: 'NOTICE', label: translatePortal(messages, 'portal.search.typeNotice', '企业公告') },
    { key: 'DOC', label: translatePortal(messages, 'portal.search.typeDoc', '帮助文档') },
  ];

  return (
    <div data-portal-channel="search" className="mx-auto max-w-4xl">
      <PortalBreadcrumbs
        items={[
          { label: homeLabel, href: portalHref(scope, '/', { defaultLocale }) },
          { label: title },
        ]}
      />

      <header className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight text-portal-text-primary sm:text-4xl">
          {title}
        </h1>
        <p className="mt-2 text-sm text-portal-text-secondary sm:text-base">{subtitle}</p>

        <Form method="get" action={searchBasePath} className="mt-6 flex flex-col gap-3 sm:flex-row">
          {activeType !== 'ALL' ? <input type="hidden" name="type" value={activeType} /> : null}
          <div className="relative flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-portal-text-muted"
            />
            <input
              type="search"
              name="q"
              defaultValue={keyword}
              key={`search-q-${keyword}`}
              maxLength={64}
              aria-label={placeholder}
              placeholder={placeholder}
              className="h-11 w-full rounded-xl border border-portal-border-strong bg-portal-surface pl-10 pr-4 text-sm text-portal-text-primary placeholder:text-portal-text-muted"
            />
          </div>
          <button
            type="submit"
            className="h-11 shrink-0 rounded-xl bg-portal-primary px-6 text-sm font-medium text-portal-primary-ink transition-colors hover:bg-portal-primary-hover"
          >
            {searchAction}
          </button>
        </Form>

        {/* 5 类聚合筛选标签页 */}
        <div
          role="tablist"
          aria-label={title}
          className="mt-5 flex flex-wrap items-center gap-2 border-b border-portal-border pb-4"
        >
          {tabs.map((tab) => {
            const active = tab.key === activeType;
            return (
              <Link
                key={tab.key}
                role="tab"
                aria-selected={active}
                to={buildSearchHref({ type: tab.key, page: 1 })}
                className={clsx(
                  'rounded-md border px-3 py-1.5 text-xs font-medium transition-colors',
                  active
                    ? 'border-portal-primary bg-portal-primary text-portal-primary-ink'
                    : 'border-portal-border bg-portal-surface text-portal-text-secondary hover:border-portal-border-strong hover:text-portal-text-primary',
                )}
              >
                {tab.label}
              </Link>
            );
          })}
        </div>
      </header>

      {/* 空词引导态 / 零命中重置态 / 结果列表 */}
      {!keyword ? (
        <PortalEmptyFilterState title={promptTitle} description={promptDesc} />
      ) : page.records.length === 0 ? (
        <PortalEmptyFilterState
          title={noResultsTitle}
          description={noResultsDesc}
          resetHref={searchBasePath}
          resetLabel={resetLabel}
        />
      ) : (
        <div>
          <p className="mb-4 text-xs text-portal-text-muted">
            {totalPrefix}{' '}
            <span className="font-mono font-semibold tabular-nums text-portal-text-primary">
              {page.total}
            </span>{' '}
            {totalSuffix}
          </p>

          <ul className="space-y-4">
            {page.records.map((hit) => {
              const targetInnerPath = mapPortalEntryTypeToPath(hit.entryType, hit.slug) ?? '/';
              const targetHref = portalHref(scope, targetInnerPath, { defaultLocale });
              const publishDate = formatPortalDate(hit.publishTime);

              return (
                <li
                  key={`${hit.entryType}-${hit.id}`}
                  data-portal-search-hit={hit.id}
                  className="rounded-xl border border-portal-border bg-portal-surface p-5 transition-colors hover:border-portal-primary-border"
                >
                  <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center rounded border border-portal-primary-border bg-portal-primary-soft px-2 py-0.5 font-medium text-portal-primary">
                      {resolveHitTypeLabel(hit.entryType, messages)}
                    </span>
                    {hit.categoryName ? (
                      <span className="rounded bg-portal-canvas px-2 py-0.5 text-portal-text-muted">
                        {hit.categoryName}
                      </span>
                    ) : null}
                    {publishDate ? (
                      <time dateTime={publishDate} className="ml-auto font-mono text-portal-text-muted">
                        {publishDate}
                      </time>
                    ) : null}
                  </div>

                  <h2 className="text-base font-semibold text-portal-text-primary">
                    <Link to={targetHref} className="transition-colors hover:text-portal-primary">
                      <HighlightedSnippet text={hit.title} keyword={keyword} />
                    </Link>
                  </h2>

                  {hit.snippet ? (
                    <p
                      data-portal-search-snippet={hit.id}
                      className="mt-2 text-sm leading-6 text-portal-text-secondary"
                    >
                      <HighlightedSnippet text={hit.snippet} keyword={keyword} />
                    </p>
                  ) : null}

                  <div className="mt-3">
                    <Link
                      to={targetHref}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-portal-primary hover:text-portal-primary-hover"
                    >
                      <span>{readDetailLabel}</span>
                      <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>

          <PortalPagination
            current={page.current}
            pages={page.pages}
            messages={messages}
            buildPageHref={(targetPage) => buildSearchHref({ page: targetPage })}
          />
        </div>
      )}
    </div>
  );
}
