import { clsx } from 'clsx';
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Download,
  FileText,
  Loader2,
  RotateCcw,
  Search,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useMatches } from 'react-router';
import { toast } from 'sonner';
import { PortalApiError } from '~/api/errors';
import { fetchPortalDownloadUrl, triggerSafeBrowserDownload } from '~/api/proxy-client';
import type { PortalEntryBriefVO, PortalRelatedDownloadVO } from '~/api/types';
import { getBuiltinPortalMessages, translatePortal, type PortalUiMessages } from '~/lib/i18n';
import {
  formatPortalFileSize,
  splitHighlightSegments,
  type PortalCategoryOption,
} from '~/lib/portal-content';
import { portalHref, type RouteScope } from '~/lib/route-scope';
import type { MarkdownTocItem } from '~/lib/safe-hast';
import type { PortalLayoutLoaderData } from '~/routes/portal-layout';

/**
 * 门户业务频道共享 UI 原语套件：
 * 1. `usePortalLayoutContext`：在任意子路由中安全读取祖先 portal-layout 的运行态站点与词典上下文；
 * 2. `PortalBreadcrumbs` / `PortalCategoryPills` / `PortalPagination` / `PortalEmptyFilterState`：
 *    统一承载面包屑、稳定分类胶囊、服务端查询参数分页与一键重置空态；
 * 3. `PortalPrevNextNav` / `PortalTocAside` / `PortalRelatedDownloadCard` / `HighlightedSnippet`：
 *    承载上下篇延伸阅读、粘性目录大纲、同源代理下载即时刷新计数卡与纯 React 关键词安全切片高亮。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export function usePortalLayoutContext(): {
  readonly layout: PortalLayoutLoaderData | undefined;
  readonly scope: RouteScope;
  readonly defaultLocale: string;
  readonly currentLocale: string;
  readonly messages: Readonly<PortalUiMessages>;
} {
  const matches = useMatches();
  let layout: PortalLayoutLoaderData | undefined;
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const candidate = matches[index]?.loaderData as Partial<PortalLayoutLoaderData> | undefined;
    if (candidate?.bootstrap && candidate?.scope) {
      layout = candidate as PortalLayoutLoaderData;
      break;
    }
  }
  const defaultLocale = layout?.bootstrap.defaultLocale || 'zh-CN';
  const currentLocale = layout?.bootstrap.currentLocale || defaultLocale;
  return {
    layout,
    scope: layout?.scope ?? { siteCode: null, locale: null },
    defaultLocale,
    currentLocale,
    messages: layout?.messages ?? getBuiltinPortalMessages(currentLocale),
  };
}

// ---------------------------------------------------------------------------
// 1. 面包屑与频道头部
// ---------------------------------------------------------------------------

export interface BreadcrumbNode {
  readonly label: string;
  readonly href?: string;
}

export function PortalBreadcrumbs({ items }: { readonly items: readonly BreadcrumbNode[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap items-center gap-1.5 text-xs text-portal-text-muted">
      {items.map((item, idx) => {
        const isLast = idx === items.length - 1;
        return (
          <span key={`${item.label}-${idx}`} className="inline-flex items-center gap-1.5">
            {idx > 0 ? <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 opacity-60" /> : null}
            {item.href && !isLast ? (
              <Link to={item.href} className="transition-colors hover:text-portal-primary">
                {item.label}
              </Link>
            ) : (
              <span className={isLast ? 'font-medium text-portal-text-regular' : undefined}>
                {item.label}
              </span>
            )}
          </span>
        );
      })}
    </nav>
  );
}

// ---------------------------------------------------------------------------
// 2. 稳定分类胶囊筛选栏与可操作重置空态
// ---------------------------------------------------------------------------

export function PortalCategoryPills({
  categories,
  activeCode,
  allLabel,
  buildHref,
}: {
  readonly categories: readonly PortalCategoryOption[];
  readonly activeCode: string;
  readonly allLabel: string;
  readonly buildHref: (categoryCode: string) => string;
}) {
  if (categories.length === 0) {
    return null;
  }

  return (
    <div
      role="group"
      aria-label={allLabel}
      data-portal-category-pills="true"
      className="flex flex-wrap items-center gap-2"
    >
      <Link
        to={buildHref('')}
        aria-current={activeCode === '' ? 'true' : undefined}
        className={clsx(
          'rounded-md border px-3 py-1.5 text-xs font-medium transition-colors',
          activeCode === ''
            ? 'border-portal-primary bg-portal-primary text-portal-primary-ink'
            : 'border-portal-border bg-portal-surface text-portal-text-secondary hover:border-portal-border-strong hover:text-portal-text-primary',
        )}
      >
        {allLabel}
      </Link>
      {categories.map((cat) => {
        const active = cat.code.toLowerCase() === activeCode.toLowerCase();
        return (
          <Link
            key={cat.code}
            to={buildHref(cat.code)}
            aria-current={active ? 'true' : undefined}
            className={clsx(
              'rounded-md border px-3 py-1.5 text-xs font-medium transition-colors',
              active
                ? 'border-portal-primary bg-portal-primary text-portal-primary-ink'
                : 'border-portal-border bg-portal-surface text-portal-text-secondary hover:border-portal-border-strong hover:text-portal-text-primary',
            )}
          >
            {cat.name}
          </Link>
        );
      })}
    </div>
  );
}

export function PortalEmptyFilterState({
  title,
  description,
  resetHref,
  resetLabel,
}: {
  readonly title: string;
  readonly description: string;
  readonly resetHref?: string;
  readonly resetLabel?: string;
}) {
  return (
    <div
      data-portal-empty-state="true"
      className="flex flex-col items-center justify-center rounded-xl border border-dashed border-portal-border-strong bg-portal-surface px-6 py-14 text-center"
    >
      <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-portal-border bg-portal-canvas text-portal-text-muted">
        <Search aria-hidden="true" className="h-5 w-5" />
      </div>
      <h2 className="mt-4 text-base font-semibold text-portal-text-primary">{title}</h2>
      <p className="mt-2 max-w-md text-sm text-portal-text-secondary">{description}</p>
      {resetHref && resetLabel ? (
        <Link
          to={resetHref}
          data-portal-reset-filters="true"
          className="mt-6 inline-flex items-center gap-1.5 rounded-lg border border-portal-border-strong bg-portal-surface px-4 py-2 text-xs font-medium text-portal-text-primary transition-colors hover:bg-portal-hover"
        >
          <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
          <span>{resetLabel}</span>
        </Link>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. 分页控件与详情页上下篇导航
// ---------------------------------------------------------------------------

export function PortalPagination({
  current,
  pages,
  messages,
  buildPageHref,
}: {
  readonly current: number;
  readonly pages: number;
  readonly messages: Readonly<PortalUiMessages>;
  readonly buildPageHref: (page: number) => string;
}) {
  if (pages <= 1) {
    return null;
  }

  const prevLabel = translatePortal(messages, 'portal.common.prevPage', '上一页');
  const nextLabel = translatePortal(messages, 'portal.common.nextPage', '下一页');

  const pageNumbers: number[] = [];
  const start = Math.max(1, current - 2);
  const end = Math.min(pages, current + 2);
  for (let p = start; p <= end; p += 1) {
    pageNumbers.push(p);
  }

  return (
    <nav
      aria-label="Pagination"
      className="mt-10 flex flex-wrap items-center justify-center gap-2"
    >
      {current > 1 ? (
        <Link
          to={buildPageHref(current - 1)}
          className="inline-flex items-center gap-1 rounded-md border border-portal-border bg-portal-surface px-3 py-1.5 text-xs font-medium text-portal-text-secondary transition-colors hover:border-portal-border-strong hover:text-portal-text-primary"
        >
          <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
          <span>{prevLabel}</span>
        </Link>
      ) : (
        <span className="inline-flex items-center gap-1 rounded-md border border-portal-border-light bg-portal-canvas px-3 py-1.5 text-xs text-portal-text-muted opacity-60">
          <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
          <span>{prevLabel}</span>
        </span>
      )}

      {pageNumbers.map((page) => (
        <Link
          key={page}
          to={buildPageHref(page)}
          aria-current={page === current ? 'page' : undefined}
          className={clsx(
            'inline-flex h-8 min-w-8 items-center justify-center rounded-md border px-2 font-mono text-xs tabular-nums transition-colors',
            page === current
              ? 'border-portal-primary bg-portal-primary font-semibold text-portal-primary-ink'
              : 'border-portal-border bg-portal-surface text-portal-text-secondary hover:border-portal-border-strong hover:text-portal-text-primary',
          )}
        >
          {page}
        </Link>
      ))}

      {current < pages ? (
        <Link
          to={buildPageHref(current + 1)}
          className="inline-flex items-center gap-1 rounded-md border border-portal-border bg-portal-surface px-3 py-1.5 text-xs font-medium text-portal-text-secondary transition-colors hover:border-portal-border-strong hover:text-portal-text-primary"
        >
          <span>{nextLabel}</span>
          <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
        </Link>
      ) : (
        <span className="inline-flex items-center gap-1 rounded-md border border-portal-border-light bg-portal-canvas px-3 py-1.5 text-xs text-portal-text-muted opacity-60">
          <span>{nextLabel}</span>
          <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
        </span>
      )}
    </nav>
  );
}

export function PortalPrevNextNav({
  prevEntry,
  nextEntry,
  basePath,
  scope,
  defaultLocale,
  messages,
}: {
  readonly prevEntry: PortalEntryBriefVO | null | undefined;
  readonly nextEntry: PortalEntryBriefVO | null | undefined;
  readonly basePath: '/products' | '/cases' | '/news' | '/docs';
  readonly scope: RouteScope;
  readonly defaultLocale: string;
  readonly messages: Readonly<PortalUiMessages>;
}) {
  if (!prevEntry && !nextEntry) {
    return null;
  }

  const prevLabel = translatePortal(messages, 'portal.common.prevEntry', '上一篇');
  const nextLabel = translatePortal(messages, 'portal.common.nextEntry', '下一篇');

  return (
    <nav
      aria-label="Related pagination"
      className="mt-10 grid gap-4 border-t border-portal-border pt-6 sm:grid-cols-2"
    >
      {prevEntry ? (
        <Link
          to={portalHref(scope, `${basePath}/${encodeURIComponent(prevEntry.slug)}`, {
            defaultLocale,
          })}
          className="group flex flex-col rounded-xl border border-portal-border bg-portal-surface p-4 transition-colors hover:border-portal-primary-border"
        >
          <span className="inline-flex items-center gap-1 text-xs text-portal-text-muted">
            <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
            <span>{prevLabel}</span>
          </span>
          <span className="mt-1.5 truncate text-sm font-semibold text-portal-text-primary group-hover:text-portal-primary">
            {prevEntry.title}
          </span>
        </Link>
      ) : (
        <div />
      )}

      {nextEntry ? (
        <Link
          to={portalHref(scope, `${basePath}/${encodeURIComponent(nextEntry.slug)}`, {
            defaultLocale,
          })}
          className="group flex flex-col items-end rounded-xl border border-portal-border bg-portal-surface p-4 text-right transition-colors hover:border-portal-primary-border"
        >
          <span className="inline-flex items-center gap-1 text-xs text-portal-text-muted">
            <span>{nextLabel}</span>
            <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
          </span>
          <span className="mt-1.5 w-full truncate text-sm font-semibold text-portal-text-primary group-hover:text-portal-primary">
            {nextEntry.title}
          </span>
        </Link>
      ) : null}
    </nav>
  );
}

// ---------------------------------------------------------------------------
// 4. 粘性目录大纲（TOC）
// ---------------------------------------------------------------------------

export function PortalTocAside({
  toc,
  title,
}: {
  readonly toc: readonly MarkdownTocItem[];
  readonly title: string;
}) {
  if (toc.length === 0) {
    return null;
  }

  return (
    <aside className="min-w-0 lg:sticky lg:top-24">
      <div className="rounded-xl border border-portal-border bg-portal-surface p-5">
        <p className="text-xs font-semibold uppercase tracking-wider text-portal-text-muted">
          {title}
        </p>
        <nav aria-label={title} className="mt-3 space-y-1.5 border-l border-portal-border pl-3">
          {toc.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              className={clsx(
                'block truncate py-0.5 text-xs text-portal-text-secondary transition-colors hover:text-portal-primary',
                item.depth === 3 && 'pl-3',
                item.depth === 4 && 'pl-6',
              )}
            >
              {item.text}
            </a>
          ))}
        </nav>
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// 5. 关联公开资料即时下载卡片（经同源代理签链并即时局部刷新计数）
// ---------------------------------------------------------------------------

export function PortalRelatedDownloadCard({
  item,
  scope,
  currentLocale,
  messages,
}: {
  readonly item: PortalRelatedDownloadVO;
  readonly scope: RouteScope;
  readonly currentLocale: string;
  readonly messages: Readonly<PortalUiMessages>;
}) {
  const [downloadCount, setDownloadCount] = useState<number>(() => Number(item.downloadCount ?? 0));
  const [loading, setLoading] = useState(false);

  const countSuffix = translatePortal(messages, 'portal.common.downloadsCount', '次下载');
  const actionLabel = translatePortal(messages, 'portal.common.downloadAction', '立即下载');
  const loadingLabel = translatePortal(messages, 'portal.common.downloading', '获取链接中…');
  const startedMsg = translatePortal(messages, 'portal.common.downloadStarted', '已开始下载文件');
  const failedMsg = translatePortal(
    messages,
    'portal.common.downloadFailed',
    '获取下载链接失败，请稍后重试',
  );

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
      if (Number.isFinite(nextCount)) {
        setDownloadCount(nextCount);
      } else {
        setDownloadCount((prev) => prev + 1);
      }
      toast.success(startedMsg);
    } catch (err) {
      toast.error(err instanceof PortalApiError ? err.message : failedMsg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      data-portal-download-card={item.id}
      className="flex flex-col justify-between gap-4 rounded-xl border border-portal-border bg-portal-surface p-5 sm:flex-row sm:items-center"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded border border-portal-border bg-portal-canvas px-2 py-0.5 font-mono text-[11px] font-semibold uppercase text-portal-text-secondary">
            <FileText aria-hidden="true" className="h-3 w-3" />
            <span>{item.fileExt || 'FILE'}</span>
          </span>
          {item.versionLabel ? (
            <span className="rounded bg-portal-primary-soft px-2 py-0.5 font-mono text-[11px] font-medium text-portal-primary">
              {item.versionLabel}
            </span>
          ) : null}
          <span className="font-mono text-xs tabular-nums text-portal-text-muted">
            {formatPortalFileSize(item.fileSize)}
          </span>
          <span
            data-portal-download-count={item.id}
            className="font-mono text-xs tabular-nums text-portal-text-muted"
          >
            {downloadCount} {countSuffix}
          </span>
        </div>
        <h3 className="mt-2 truncate text-sm font-semibold text-portal-text-primary">
          {item.title}
        </h3>
        {item.summary ? (
          <p className="mt-1 line-clamp-2 text-xs leading-5 text-portal-text-secondary">
            {item.summary}
          </p>
        ) : null}
      </div>

      <button
        type="button"
        disabled={loading}
        onClick={handleDownload}
        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-portal-primary px-4 py-2 text-xs font-medium text-portal-primary-ink transition-colors hover:bg-portal-primary-hover disabled:opacity-60"
      >
        {loading ? (
          <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Download aria-hidden="true" className="h-3.5 w-3.5" />
        )}
        <span>{loading ? loadingLabel : actionLabel}</span>
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 6. 纯 React 关键词安全切片高亮（零 dangerouslySetInnerHTML）
// ---------------------------------------------------------------------------

export function HighlightedSnippet({
  text,
  keyword,
}: {
  readonly text: string | null | undefined;
  readonly keyword: string;
}) {
  const segments = splitHighlightSegments(text, keyword);
  if (segments.length === 0) {
    return null;
  }

  return (
    <>
      {segments.map((segment, index) =>
        segment.matched ? (
          <mark
            key={index}
            className="rounded-xs bg-portal-primary-soft px-0.5 font-semibold text-portal-primary"
          >
            {segment.text}
          </mark>
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </>
  );
}
