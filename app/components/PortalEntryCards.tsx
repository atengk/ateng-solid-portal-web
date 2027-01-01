import { clsx } from 'clsx';
import { ArrowRight, Eye, Pin } from 'lucide-react';
import { Link } from 'react-router';
import type { PortalEntryCardVO } from '~/api/types';
import { translatePortal, type PortalUiMessages } from '~/lib/i18n';
import {
  extractCaseCardMeta,
  extractNewsArticleMeta,
  extractProductSpecCount,
  formatPortalDate,
} from '~/lib/portal-content';
import { portalHref, type RouteScope } from '~/lib/route-scope';
import { sanitizeSafeUrl } from '~/lib/safe-hast';

/**
 * 门户三大内容频道（产品与方案、客户案例、新闻与公告）复用卡片组件：
 * 1. 同时服务于首页 `products_showcase` / `cases_showcase` / `news_showcase` 区块及各频道列表页；
 * 2. 全部站内链接统一经 `portalHref()` 自动继承 4 态 `Route Scope`；
 * 3. 所有封面图均经 `sanitizeSafeUrl(url, 'src')` 清洗并带 `loading="lazy" decoding="async"`。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export interface PortalEntryCardProps {
  readonly card: PortalEntryCardVO;
  readonly scope: RouteScope;
  readonly defaultLocale: string;
  readonly messages: Readonly<PortalUiMessages>;
}

/** 产品与解决方案卡片 */
export function PortalProductCard({
  card,
  scope,
  defaultLocale,
  messages,
}: PortalEntryCardProps) {
  const detailHref = portalHref(scope, `/products/${encodeURIComponent(card.slug)}`, {
    defaultLocale,
  });
  const safeCover = sanitizeSafeUrl(card.coverUrl, 'src');
  const specCount = extractProductSpecCount(card);
  const readDetailText = translatePortal(messages, 'portal.home.readDetail', '查看详情');
  const specsSuffix = translatePortal(messages, 'portal.home.specsCountSuffix', '项参数');
  const pinnedLabel = translatePortal(messages, 'portal.home.pinned', '置顶');

  return (
    <article className="group flex flex-col overflow-hidden rounded-xl border border-portal-border bg-portal-surface transition-colors hover:border-portal-primary-border">
      {safeCover ? (
        <div className="aspect-[16/9] w-full overflow-hidden border-b border-portal-border-light bg-portal-canvas">
          <img
            src={safeCover}
            alt={card.title}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02] motion-reduce:transform-none"
          />
        </div>
      ) : null}

      <div className="flex flex-1 flex-col p-5 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {card.categoryName ? (
            <span className="inline-flex items-center rounded-md border border-portal-primary-border bg-portal-primary-soft px-2 py-0.5 text-xs font-medium text-portal-primary">
              {card.categoryName}
            </span>
          ) : null}
          {card.isPinned === 1 ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-portal-warning-soft px-2 py-0.5 text-xs font-medium text-portal-warning">
              <Pin aria-hidden="true" className="h-3 w-3" />
              <span>{pinnedLabel}</span>
            </span>
          ) : null}
        </div>

        <h3 className="text-base font-semibold leading-snug text-portal-text-primary transition-colors group-hover:text-portal-primary">
          <Link to={detailHref} className="focus:outline-none">
            {card.title}
          </Link>
        </h3>

        {card.summary ? (
          <p className="mt-2.5 line-clamp-3 flex-1 text-sm leading-6 text-portal-text-secondary">
            {card.summary}
          </p>
        ) : (
          <div className="flex-1" />
        )}

        <div className="mt-5 flex items-center justify-between border-t border-portal-border-light pt-3.5 text-xs font-semibold">
          <Link
            to={detailHref}
            className="inline-flex items-center gap-1 text-portal-primary transition-colors hover:text-portal-primary-hover"
          >
            <span>{readDetailText}</span>
            <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
          </Link>
          {specCount > 0 ? (
            <span className="font-mono font-medium tabular-nums text-portal-text-muted">
              {specCount} {specsSuffix}
            </span>
          ) : null}
        </div>
      </div>
    </article>
  );
}

/** 客户案例卡片 */
export function PortalCaseCard({
  card,
  scope,
  defaultLocale,
  messages,
}: PortalEntryCardProps) {
  const detailHref = portalHref(scope, `/cases/${encodeURIComponent(card.slug)}`, {
    defaultLocale,
  });
  const safeCover = sanitizeSafeUrl(card.coverUrl, 'src');
  const { clientName, industry, metrics } = extractCaseCardMeta(card);
  const pinnedLabel = translatePortal(messages, 'portal.home.pinned', '置顶');
  const readDetailText = translatePortal(messages, 'portal.home.readDetail', '查看详情');

  return (
    <article className="group flex flex-col overflow-hidden rounded-xl border border-portal-border bg-portal-surface transition-colors hover:border-portal-primary-border">
      {safeCover ? (
        <div className="aspect-[16/9] w-full overflow-hidden border-b border-portal-border-light bg-portal-canvas">
          <img
            src={safeCover}
            alt={card.title}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02] motion-reduce:transform-none"
          />
        </div>
      ) : null}

      <div className="flex flex-1 flex-col p-5 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {industry ? (
              <span className="inline-flex items-center rounded-md border border-portal-border bg-portal-canvas px-2 py-0.5 text-xs font-medium text-portal-text-secondary">
                {industry}
              </span>
            ) : null}
            {card.isPinned === 1 ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-portal-warning-soft px-2 py-0.5 text-xs font-medium text-portal-warning">
                <Pin aria-hidden="true" className="h-3 w-3" />
                <span>{pinnedLabel}</span>
              </span>
            ) : null}
          </div>
          {clientName ? (
            <span className="truncate text-xs text-portal-text-muted">{clientName}</span>
          ) : null}
        </div>

        <h3 className="text-base font-semibold leading-snug text-portal-text-primary transition-colors group-hover:text-portal-primary">
          <Link to={detailHref} className="focus:outline-none">
            {card.title}
          </Link>
        </h3>

        {card.summary ? (
          <p className="mt-2.5 line-clamp-3 flex-1 text-sm leading-6 text-portal-text-secondary">
            {card.summary}
          </p>
        ) : (
          <div className="flex-1" />
        )}

        {metrics.length > 0 ? (
          <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-portal-border-light pt-4">
            {metrics.slice(0, 2).map((metric, idx) => (
              <div key={`${metric.label}-${idx}`} className="min-w-0">
                <dd className="truncate font-mono text-lg font-bold tabular-nums text-portal-primary">
                  {metric.value}
                </dd>
                <dt className="mt-0.5 truncate text-xs text-portal-text-secondary">{metric.label}</dt>
              </div>
            ))}
          </dl>
        ) : (
          <div className="mt-5 border-t border-portal-border-light pt-3.5 text-xs font-semibold">
            <Link
              to={detailHref}
              className="inline-flex items-center gap-1 text-portal-primary transition-colors hover:text-portal-primary-hover"
            >
              <span>{readDetailText}</span>
              <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
            </Link>
          </div>
        )}
      </div>
    </article>
  );
}

/** 新闻资讯与企业公告卡片（统一跳转洁净规范路径 /news/:slug） */
export function PortalNewsCard({
  card,
  scope,
  defaultLocale,
  messages,
}: PortalEntryCardProps) {
  const isNotice = card.entryType.trim().toUpperCase() === 'NOTICE';
  const detailHref = portalHref(scope, `/news/${encodeURIComponent(card.slug)}`, {
    defaultLocale,
  });
  const safeCover = sanitizeSafeUrl(card.coverUrl, 'src');
  const publishDate = formatPortalDate(card.publishTime ?? card.updateTime);
  const { tags } = extractNewsArticleMeta(card.extraI18n, card.extra);
  const viewCount = Number(card.viewCount ?? 0);
  const typeLabel = isNotice
    ? translatePortal(messages, 'portal.home.newsTypeNotice', '企业公告')
    : translatePortal(messages, 'portal.home.newsTypeNews', '新闻资讯');
  const pinnedLabel = translatePortal(messages, 'portal.home.pinned', '置顶');
  const viewsSuffix = translatePortal(messages, 'portal.common.views', '次阅读');

  return (
    <article className="group flex flex-col overflow-hidden rounded-xl border border-portal-border bg-portal-surface transition-colors hover:border-portal-primary-border">
      {safeCover ? (
        <div className="aspect-[16/9] w-full overflow-hidden border-b border-portal-border-light bg-portal-canvas">
          <img
            src={safeCover}
            alt={card.title}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02] motion-reduce:transform-none"
          />
        </div>
      ) : null}

      <div className="flex flex-1 flex-col p-5 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span
            className={clsx(
              'inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium',
              isNotice
                ? 'border-portal-primary-border bg-portal-primary-soft text-portal-primary'
                : 'border-portal-border bg-portal-canvas text-portal-text-secondary',
            )}
          >
            {typeLabel}
          </span>
          {card.categoryName ? (
            <span className="inline-flex items-center rounded-md border border-portal-border-light bg-portal-canvas px-2 py-0.5 text-xs text-portal-text-muted">
              {card.categoryName}
            </span>
          ) : null}
          {card.isPinned === 1 ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-portal-warning-soft px-2 py-0.5 text-xs font-medium text-portal-warning">
              <Pin aria-hidden="true" className="h-3 w-3" />
              <span>{pinnedLabel}</span>
            </span>
          ) : null}
          {publishDate ? (
            <time
              dateTime={publishDate}
              className="ml-auto font-mono text-xs tabular-nums text-portal-text-muted"
            >
              {publishDate}
            </time>
          ) : null}
        </div>

        <h3 className="text-base font-semibold leading-snug text-portal-text-primary transition-colors group-hover:text-portal-primary">
          <Link to={detailHref} className="focus:outline-none">
            {card.title}
          </Link>
        </h3>

        {card.summary ? (
          <p className="mt-2.5 line-clamp-3 flex-1 text-sm leading-6 text-portal-text-secondary">
            {card.summary}
          </p>
        ) : (
          <div className="flex-1" />
        )}

        {(tags.length > 0 || viewCount > 0) ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-portal-border-light pt-3 text-xs text-portal-text-muted">
            <div className="flex flex-wrap items-center gap-1.5">
              {tags.slice(0, 3).map((tag) => (
                <span
                  key={tag}
                  className="rounded bg-portal-canvas px-2 py-0.5 text-[11px] text-portal-text-secondary"
                >
                  #{tag}
                </span>
              ))}
            </div>
            {viewCount > 0 ? (
              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                <Eye aria-hidden="true" className="h-3.5 w-3.5" />
                <span>
                  {viewCount} {viewsSuffix}
                </span>
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}
