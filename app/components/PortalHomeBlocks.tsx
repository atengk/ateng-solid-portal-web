import { clsx } from 'clsx';
import { ArrowRight, ChevronDown, ExternalLink } from 'lucide-react';
import { useCallback, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { PortalBootstrapVO, PortalHomeBlockVO } from '~/api/types';
import {
  PortalCaseCard,
  PortalNewsCard,
  PortalProductCard,
} from '~/components/PortalEntryCards';
import { resolvePortalFeatureIcon } from '~/lib/icons';
import { translatePortal, type PortalUiMessages } from '~/lib/i18n';
import {
  asPlainRecord,
  clampGridColumns,
  extractFaqBlockItems,
  parseBlockCta,
  readTrimmedString,
  resolveScopedSafeLink,
  sortPortalHomeBlocks,
  type PortalCtaLink,
} from '~/lib/portal-content';
import { portalHref, type RouteScope } from '~/lib/route-scope';
import { sanitizeSafeUrl } from '~/lib/safe-hast';

/**
 * 门户 10 类受控首页结构化区块（Portal Section Block）生产级渲染引擎：
 * 1. 全量覆盖 10 类受控白名单：`hero`、`stats`、`features`、`products_showcase`、`cases_showcase`、
 *    `logo_wall`、`testimonials`、`news_showcase`、`faq`、`cta_banner`，遇未知 `blockType` 静默忽略不崩页；
 * 2. 严守首屏 LCP 与零私货铁律：`hero` 强制静态直出严禁 `opacity: 0`，存在 `backgroundImageUrl` 时双栏展示且主图
 *    使用 `loading="eager"` + `fetchPriority="high"`，无配图时采用克制居中单栏网格底纹排版（严禁硬编码框架架构图/文案）；
 * 3. `faq` 基于原生语义 `<details>/<summary>` 实现（首条默认展开），区块头「全部展开/全部收起」按钮与每项原生
 *    `toggle` 事件双向同步 `aria-expanded`；
 * 4. 全仓零 `dangerouslySetInnerHTML`，所有外链经安全协议清洗并附 `target="_blank" rel="noopener noreferrer"`，
 *    所有站内链接经 `portalHref()` 自动继承 4 态 `Route Scope`。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export interface PortalHomeBlocksProps {
  readonly blocks: readonly PortalHomeBlockVO[];
  readonly bootstrap?: PortalBootstrapVO;
  readonly scope: RouteScope;
  readonly messages: Readonly<PortalUiMessages>;
}

interface BlockRenderContext {
  readonly block: PortalHomeBlockVO;
  readonly scope: RouteScope;
  readonly defaultLocale: string;
  readonly messages: Readonly<PortalUiMessages>;
}

// ---------------------------------------------------------------------------
// 通用按钮、区块标题栏与列数映射
// ---------------------------------------------------------------------------

function CtaButton({
  cta,
  variant,
  onDark = false,
}: {
  readonly cta: PortalCtaLink;
  readonly variant: 'primary' | 'secondary';
  readonly onDark?: boolean;
}) {
  const className = clsx(
    'inline-flex items-center justify-center gap-2 rounded-lg px-5 py-2.5 text-sm font-medium transition-colors',
    variant === 'primary'
      ? 'bg-portal-primary text-portal-primary-ink shadow-xs hover:bg-portal-primary-hover'
      : onDark
        ? 'border border-slate-500/50 bg-slate-800/70 text-slate-100 hover:border-slate-300/60 hover:bg-slate-700/80'
        : 'border border-portal-border-strong bg-portal-surface text-portal-text-primary hover:bg-portal-hover',
  );

  if (cta.external) {
    return (
      <a
        href={cta.href}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
      >
        <span>{cta.label}</span>
        <ExternalLink aria-hidden="true" className="h-3.5 w-3.5 opacity-80" />
      </a>
    );
  }

  return (
    <Link to={cta.href} className={className}>
      <span>{cta.label}</span>
      {variant === 'primary' ? <ArrowRight aria-hidden="true" className="h-4 w-4" /> : null}
    </Link>
  );
}

function SectionHeading({
  title,
  subtitle,
  action,
  headingId,
}: {
  readonly title?: string | null;
  readonly subtitle?: string | null;
  readonly action?: React.ReactNode;
  readonly headingId?: string;
}) {
  const cleanTitle = title?.trim();
  const cleanSubtitle = subtitle?.trim();
  if (!cleanTitle && !cleanSubtitle && !action) {
    return null;
  }

  return (
    <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-2xl">
        {cleanTitle ? (
          <h2
            id={headingId}
            className="text-2xl font-bold tracking-tight text-portal-text-primary sm:text-3xl"
          >
            {cleanTitle}
          </h2>
        ) : null}
        {cleanSubtitle ? (
          <p className="mt-2.5 text-sm leading-6 text-portal-text-secondary sm:text-base">
            {cleanSubtitle}
          </p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

function resolveGridColsClass(columns: number): string {
  switch (columns) {
    case 2:
      return 'grid-cols-1 sm:grid-cols-2';
    case 4:
      return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4';
    case 5:
      return 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5';
    case 6:
      return 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6';
    case 3:
    default:
      return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';
  }
}

// ---------------------------------------------------------------------------
// 1. hero：首屏主视觉（强制静态直出，零 opacity: 0，零硬编码框架私货）
// ---------------------------------------------------------------------------

function HeroBlock({ block, scope, defaultLocale }: BlockRenderContext) {
  const config = asPlainRecord(block.config);
  const content = asPlainRecord(block.content);

  const title = readTrimmedString(block.title ?? content.title);
  const subtitle = readTrimmedString(block.subtitle ?? content.subtitle);
  const primaryCta = parseBlockCta(content.primaryCta, scope, defaultLocale);
  const secondaryCta = parseBlockCta(content.secondaryCta, scope, defaultLocale);

  // 可选顶部公告胶囊条：{ badge?, text, href? }
  const announcementRec = asPlainRecord(content.announcement);
  const announcementText = readTrimmedString(announcementRec.text);
  const announcementBadge = readTrimmedString(announcementRec.badge);
  const announcementLink = resolveScopedSafeLink(
    announcementRec.href ?? announcementRec.url,
    scope,
    defaultLocale,
  );

  const bgImageUrl = sanitizeSafeUrl(
    config.backgroundImageUrl ?? content.backgroundImageUrl,
    'src',
  );

  if (!title && !subtitle && !primaryCta && !secondaryCta && !bgImageUrl) {
    return null;
  }

  const announcementInner = announcementText ? (
    <>
      {announcementBadge ? (
        <span className="inline-flex shrink-0 items-center rounded-full bg-portal-primary-soft px-2.5 py-0.5 text-xs font-semibold text-portal-primary">
          {announcementBadge}
        </span>
      ) : null}
      <span className="text-xs font-medium text-portal-text-regular sm:text-sm">
        {announcementText}
      </span>
    </>
  ) : null;

  const announcementNode = announcementInner ? (
    announcementLink ? (
      announcementLink.external ? (
        <a
          href={announcementLink.href}
          target="_blank"
          rel="noopener noreferrer"
          className="mb-6 inline-flex max-w-full items-center gap-2 rounded-full border border-portal-border-strong bg-portal-surface py-1.5 pl-2 pr-3.5 transition-colors hover:border-portal-primary"
        >
          {announcementInner}
          <ExternalLink aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-portal-text-muted" />
        </a>
      ) : (
        <Link
          to={announcementLink.href}
          className="mb-6 inline-flex max-w-full items-center gap-2 rounded-full border border-portal-border-strong bg-portal-surface py-1.5 pl-2 pr-3.5 transition-colors hover:border-portal-primary"
        >
          {announcementInner}
          <ArrowRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-portal-text-muted" />
        </Link>
      )
    ) : (
      <div className="mb-6 inline-flex max-w-full items-center gap-2 rounded-full border border-portal-border-strong bg-portal-surface py-1.5 pl-2 pr-3.5">
        {announcementInner}
      </div>
    )
  ) : null;

  return (
    <section
      data-portal-block="hero"
      data-portal-block-code={block.blockCode}
      className={clsx(
        'relative overflow-hidden rounded-2xl border border-portal-border bg-portal-surface px-6 py-12 sm:px-10 sm:py-16 lg:px-12 lg:py-20',
        !bgImageUrl && 'portal-hero-grid-bg',
      )}
    >
      {bgImageUrl ? (
        <div className="grid items-center gap-8 lg:grid-cols-12 lg:gap-12">
          <div className="lg:col-span-6">
            {announcementNode}
            {title ? (
              <h1 className="text-balance text-3xl font-bold tracking-tight text-portal-text-primary sm:text-4xl lg:text-5xl lg:leading-[1.15]">
                {title}
              </h1>
            ) : null}
            {subtitle ? (
              <p className="mt-5 max-w-xl text-base leading-7 text-portal-text-secondary sm:text-lg">
                {subtitle}
              </p>
            ) : null}
            {primaryCta || secondaryCta ? (
              <div className="mt-8 flex flex-wrap items-center gap-3">
                {primaryCta ? <CtaButton cta={primaryCta} variant="primary" /> : null}
                {secondaryCta ? <CtaButton cta={secondaryCta} variant="secondary" /> : null}
              </div>
            ) : null}
          </div>

          <div className="lg:col-span-6">
            <div className="overflow-hidden rounded-xl border border-portal-border bg-portal-canvas">
              <img
                src={bgImageUrl}
                alt={title || block.blockCode}
                loading="eager"
                fetchPriority="high"
                decoding="async"
                className="aspect-[16/10] w-full object-cover"
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="mx-auto flex max-w-3xl flex-col items-center text-center">
          {announcementNode}
          {title ? (
            <h1 className="text-balance text-3xl font-bold tracking-tight text-portal-text-primary sm:text-4xl lg:text-5xl lg:leading-[1.15]">
              {title}
            </h1>
          ) : null}
          {subtitle ? (
            <p className="mt-5 max-w-2xl text-base leading-7 text-portal-text-secondary sm:text-lg">
              {subtitle}
            </p>
          ) : null}
          {primaryCta || secondaryCta ? (
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              {primaryCta ? <CtaButton cta={primaryCta} variant="primary" /> : null}
              {secondaryCta ? <CtaButton cta={secondaryCta} variant="secondary" /> : null}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// 2. stats：量化指标带（tabular-nums 等宽数字 + 细线分隔）
// ---------------------------------------------------------------------------

function StatsBlock({ block }: BlockRenderContext) {
  const config = asPlainRecord(block.config);
  const content = asPlainRecord(block.content);
  const rawItems = Array.isArray(content.items) ? content.items : [];

  const items = rawItems
    .map((item) => {
      const rec = asPlainRecord(item);
      return {
        label: readTrimmedString(rec.label),
        value: readTrimmedString(rec.value),
        suffix: readTrimmedString(rec.suffix),
        description: readTrimmedString(rec.description),
      };
    })
    .filter((item) => item.label && item.value);

  if (items.length === 0) {
    return null;
  }

  const defaultCols = items.length >= 4 ? 4 : Math.max(2, items.length);
  const columns = clampGridColumns(config.columns, defaultCols, 2, 6);

  return (
    <section
      data-portal-block="stats"
      data-portal-block-code={block.blockCode}
      className="py-2"
    >
      <SectionHeading title={block.title} subtitle={block.subtitle} />
      <dl
        className={clsx(
          'grid overflow-hidden rounded-xl border border-portal-border bg-portal-surface',
          resolveGridColsClass(columns),
        )}
      >
        {items.map((item, idx) => (
          <div
            key={`${item.label}-${idx}`}
            className="border-b border-r border-portal-border-light px-6 py-6"
          >
            <dd className="flex items-baseline gap-1 font-mono text-3xl font-bold tracking-tight tabular-nums text-portal-text-primary">
              <span>{item.value}</span>
              {item.suffix ? (
                <span className="text-lg font-semibold text-portal-primary">{item.suffix}</span>
              ) : null}
            </dd>
            <dt className="mt-2 text-sm font-medium text-portal-text-regular">{item.label}</dt>
            {item.description ? (
              <p className="mt-1 text-xs leading-5 text-portal-text-secondary">
                {item.description}
              </p>
            ) : null}
          </div>
        ))}
      </dl>
    </section>
  );
}

// ---------------------------------------------------------------------------
// 3. features：核心能力网格（静态线性 Lucide 图标白名单 + 未知图标平稳回退）
// ---------------------------------------------------------------------------

function FeaturesBlock({ block, scope, defaultLocale, messages }: BlockRenderContext) {
  const config = asPlainRecord(block.config);
  const content = asPlainRecord(block.content);
  const rawItems = Array.isArray(content.items) ? content.items : [];

  const items = rawItems
    .map((item) => {
      const rec = asPlainRecord(item);
      return {
        title: readTrimmedString(rec.title),
        description: readTrimmedString(rec.description),
        icon: readTrimmedString(rec.icon),
        link: resolveScopedSafeLink(rec.href ?? rec.url, scope, defaultLocale),
      };
    })
    .filter((item) => item.title);

  if (items.length === 0) {
    return null;
  }

  const columns = clampGridColumns(config.columns, 3, 2, 4);
  const readDetailText = translatePortal(messages, 'portal.home.readDetail', '查看详情');

  return (
    <section
      data-portal-block="features"
      data-portal-block-code={block.blockCode}
    >
      <SectionHeading title={block.title} subtitle={block.subtitle} />
      <div className={clsx('grid gap-5', resolveGridColsClass(columns))}>
        {items.map((item, idx) => {
          const { Icon, resolvedKey, isFallback } = resolvePortalFeatureIcon(item.icon);

          return (
            <article
              key={`${item.title}-${idx}`}
              className="flex flex-col rounded-xl border border-portal-border bg-portal-surface p-6 transition-colors hover:border-portal-primary-border"
            >
              <div
                data-portal-feature-icon={resolvedKey}
                data-portal-icon-fallback={isFallback ? 'true' : 'false'}
                className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-lg border border-portal-primary-border bg-portal-primary-soft text-portal-primary"
              >
                <Icon aria-hidden="true" className="h-5 w-5" />
              </div>

              <h3 className="text-base font-semibold text-portal-text-primary">{item.title}</h3>
              {item.description ? (
                <p className="mt-2 flex-1 text-sm leading-6 text-portal-text-secondary">
                  {item.description}
                </p>
              ) : (
                <div className="flex-1" />
              )}

              {item.link ? (
                <div className="mt-4 pt-2 text-xs font-semibold">
                  {item.link.external ? (
                    <a
                      href={item.link.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-portal-primary hover:text-portal-primary-hover"
                    >
                      <span>{readDetailText}</span>
                      <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
                    </a>
                  ) : (
                    <Link
                      to={item.link.href}
                      className="inline-flex items-center gap-1 text-portal-primary hover:text-portal-primary-hover"
                    >
                      <span>{readDetailText}</span>
                      <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                    </Link>
                  )}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// 4/5/8. 三类橱窗区块（直接消费后端内嵌 embeddedItems，零二次瀑布流请求）
// ---------------------------------------------------------------------------

function ShowcaseBlock({
  block,
  scope,
  defaultLocale,
  messages,
  kind,
}: BlockRenderContext & { readonly kind: 'products' | 'cases' | 'news' }) {
  const items = Array.isArray(block.embeddedItems) ? block.embeddedItems : [];
  if (items.length === 0) {
    return null;
  }

  const content = asPlainRecord(block.content);
  const customMoreCta = parseBlockCta(content.moreCta, scope, defaultLocale);
  const fallbackChannelPath =
    kind === 'products' ? '/products' : kind === 'cases' ? '/cases' : '/news';
  const defaultMoreLabel = translatePortal(messages, 'portal.home.viewAll', '查看全部');

  const moreCta: PortalCtaLink = customMoreCta ?? {
    label: defaultMoreLabel,
    href: portalHref(scope, fallbackChannelPath, { defaultLocale }),
    external: false,
  };

  const moreButton = moreCta.external ? (
    <a
      href={moreCta.href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 rounded-lg border border-portal-border-strong bg-portal-surface px-3.5 py-2 text-xs font-medium text-portal-text-primary transition-colors hover:bg-portal-hover"
    >
      <span>{moreCta.label}</span>
      <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
    </a>
  ) : (
    <Link
      to={moreCta.href}
      className="inline-flex items-center gap-1.5 rounded-lg border border-portal-border-strong bg-portal-surface px-3.5 py-2 text-xs font-medium text-portal-text-primary transition-colors hover:bg-portal-hover"
    >
      <span>{moreCta.label}</span>
      <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
    </Link>
  );

  return (
    <section
      data-portal-block={block.blockType}
      data-portal-block-code={block.blockCode}
    >
      <SectionHeading title={block.title} subtitle={block.subtitle} action={moreButton} />
      <div
        className={clsx(
          'grid gap-5',
          kind === 'news' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3',
        )}
      >
        {items.map((card) => {
          if (kind === 'products') {
            return (
              <PortalProductCard
                key={card.id}
                card={card}
                scope={scope}
                defaultLocale={defaultLocale}
                messages={messages}
              />
            );
          }
          if (kind === 'cases') {
            return (
              <PortalCaseCard
                key={card.id}
                card={card}
                scope={scope}
                defaultLocale={defaultLocale}
                messages={messages}
              />
            );
          }
          return (
            <PortalNewsCard
              key={card.id}
              card={card}
              scope={scope}
              defaultLocale={defaultLocale}
              messages={messages}
            />
          );
        })}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// 6. logo_wall：客户/合作伙伴 Logo 墙（图片格与纯排版铭牌格混排，零强制轮播）
// ---------------------------------------------------------------------------

function LogoWallBlock({ block, scope, defaultLocale }: BlockRenderContext) {
  const content = asPlainRecord(block.content);
  const rawItems = Array.isArray(content.items) ? content.items : [];

  const items = rawItems
    .map((item) => {
      const rec = asPlainRecord(item);
      return {
        name: readTrimmedString(rec.name),
        logoUrl: sanitizeSafeUrl(rec.logoUrl, 'src'),
        link: resolveScopedSafeLink(rec.url ?? rec.href, scope, defaultLocale),
      };
    })
    .filter((item) => item.name || item.logoUrl);

  if (items.length === 0) {
    return null;
  }

  return (
    <section
      data-portal-block="logo_wall"
      data-portal-block-code={block.blockCode}
    >
      {block.title ? (
        <div className="mb-5 text-center">
          <h2 className="text-sm font-semibold tracking-wide text-portal-text-secondary">
            {block.title}
          </h2>
          {block.subtitle ? (
            <p className="mt-1 text-xs text-portal-text-muted">{block.subtitle}</p>
          ) : null}
        </div>
      ) : null}

      <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-portal-border bg-portal-surface sm:grid-cols-3 lg:grid-cols-6">
        {items.map((item, idx) => {
          const cellBody = item.logoUrl ? (
            <img
              src={item.logoUrl}
              alt={item.name || `Partner ${idx + 1}`}
              loading="lazy"
              decoding="async"
              className="max-h-8 max-w-[132px] object-contain opacity-80 grayscale transition duration-200 hover:opacity-100 hover:grayscale-0 motion-reduce:transition-none"
            />
          ) : (
            <span
              data-portal-logo-wordmark="true"
              className="truncate text-sm font-semibold tracking-tight text-portal-text-secondary"
            >
              {item.name}
            </span>
          );

          const cellClass =
            'flex min-h-[72px] items-center justify-center border-b border-r border-portal-border-light px-4 py-4 transition-colors hover:bg-portal-hover motion-reduce:transition-none';

          if (item.link) {
            if (item.link.external) {
              return (
                <a
                  key={`${item.name}-${idx}`}
                  href={item.link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={item.name || undefined}
                  className={cellClass}
                >
                  {cellBody}
                </a>
              );
            }
            return (
              <Link
                key={`${item.name}-${idx}`}
                to={item.link.href}
                aria-label={item.name || undefined}
                className={cellClass}
              >
                {cellBody}
              </Link>
            );
          }

          return (
            <div key={`${item.name}-${idx}`} className={cellClass}>
              {cellBody}
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// 7. testimonials：3 列语义 <blockquote> 客户证言卡片
// ---------------------------------------------------------------------------

function TestimonialsBlock({ block }: BlockRenderContext) {
  const content = asPlainRecord(block.content);
  const rawItems = Array.isArray(content.items) ? content.items : [];

  const items = rawItems
    .map((item) => {
      const rec = asPlainRecord(item);
      return {
        quote: readTrimmedString(rec.quote),
        author: readTrimmedString(rec.author),
        role: readTrimmedString(rec.role),
        company: readTrimmedString(rec.company),
      };
    })
    .filter((item) => item.quote && item.author);

  if (items.length === 0) {
    return null;
  }

  return (
    <section
      data-portal-block="testimonials"
      data-portal-block-code={block.blockCode}
    >
      <SectionHeading title={block.title} subtitle={block.subtitle} />
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
        {items.map((item, idx) => {
          const metaLine = [item.role, item.company].filter(Boolean).join(' · ');
          return (
            <blockquote
              key={`${item.author}-${idx}`}
              className="m-0 flex flex-col justify-between rounded-xl border border-portal-border bg-portal-surface p-6"
            >
              <p className="text-sm leading-7 text-portal-text-regular">“{item.quote}”</p>
              <footer className="mt-5 border-t border-portal-border-light pt-3.5">
                <div className="text-sm font-semibold text-portal-text-primary">{item.author}</div>
                {metaLine ? (
                  <div className="mt-0.5 text-xs text-portal-text-secondary">{metaLine}</div>
                ) : null}
              </footer>
            </blockquote>
          );
        })}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// 9. faq：原生语义 <details>/<summary> + 「全部展开 / 全部收起」双向同步
// ---------------------------------------------------------------------------

function FaqBlock({ block, messages }: BlockRenderContext) {
  const items = extractFaqBlockItems(block);
  const headingId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  // 首条默认展开；当仅 1 条问答时初始即为全部展开
  const [allExpanded, setAllExpanded] = useState<boolean>(() => items.length === 1);

  const syncExpandedStateFromDom = useCallback(() => {
    const container = listRef.current;
    if (!container) {
      return;
    }
    const nodes = Array.from(container.querySelectorAll<HTMLDetailsElement>(':scope > details'));
    if (nodes.length === 0) {
      return;
    }
    setAllExpanded(nodes.every((node) => node.open));
  }, []);

  const handleToggleAll = useCallback(() => {
    const container = listRef.current;
    if (!container) {
      return;
    }
    const nextOpen = !allExpanded;
    const nodes = Array.from(container.querySelectorAll<HTMLDetailsElement>(':scope > details'));
    for (const node of nodes) {
      node.open = nextOpen;
    }
    setAllExpanded(nextOpen);
  }, [allExpanded]);

  if (items.length === 0) {
    return null;
  }

  const expandAllLabel = translatePortal(messages, 'portal.home.faqExpandAll', '全部展开');
  const collapseAllLabel = translatePortal(messages, 'portal.home.faqCollapseAll', '全部收起');

  const toggleAllButton = (
    <button
      type="button"
      data-portal-faq-toggle-all="true"
      aria-expanded={allExpanded}
      onClick={handleToggleAll}
      className="inline-flex items-center rounded-lg border border-portal-border-strong bg-portal-surface px-3.5 py-2 text-xs font-medium text-portal-text-primary transition-colors hover:bg-portal-hover"
    >
      {allExpanded ? collapseAllLabel : expandAllLabel}
    </button>
  );

  return (
    <section
      data-portal-block="faq"
      data-portal-block-code={block.blockCode}
      aria-labelledby={block.title ? headingId : undefined}
    >
      <SectionHeading
        title={block.title}
        subtitle={block.subtitle}
        headingId={headingId}
        action={toggleAllButton}
      />

      <div ref={listRef} className="max-w-3xl space-y-3">
        {items.map((item, idx) => (
          <details
            key={`${item.question}-${idx}`}
            open={idx === 0}
            onToggle={syncExpandedStateFromDom}
            className="portal-faq-item group overflow-hidden rounded-xl border border-portal-border bg-portal-surface"
          >
            <summary className="flex cursor-pointer items-center gap-3 px-5 py-4 text-sm font-semibold text-portal-text-primary transition-colors hover:bg-portal-hover sm:text-base">
              <ChevronDown
                aria-hidden="true"
                className="h-4 w-4 shrink-0 -rotate-90 text-portal-primary transition-transform duration-200 group-open:rotate-0 motion-reduce:transition-none"
              />
              <span>{item.question}</span>
            </summary>
            <div className="px-5 pb-5 pl-12 text-sm leading-7 text-portal-text-secondary">
              {item.answer}
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// 10. cta_banner：高对比深岩行动号召横幅容器（可选背景图叠层）
// ---------------------------------------------------------------------------

function CtaBannerBlock({ block, scope, defaultLocale }: BlockRenderContext) {
  const config = asPlainRecord(block.config);
  const content = asPlainRecord(block.content);

  const title = readTrimmedString(block.title ?? content.title);
  const subtitle = readTrimmedString(block.subtitle ?? content.subtitle);
  const primaryCta = parseBlockCta(content.primaryCta, scope, defaultLocale);
  const secondaryCta = parseBlockCta(content.secondaryCta, scope, defaultLocale);
  const bgImageUrl = sanitizeSafeUrl(
    config.backgroundImageUrl ?? content.backgroundImageUrl,
    'src',
  );

  if (!title && !subtitle && !primaryCta && !secondaryCta) {
    return null;
  }

  return (
    <section
      data-portal-block="cta_banner"
      data-portal-block-code={block.blockCode}
      className="relative overflow-hidden rounded-2xl border border-slate-700/70 bg-slate-900 px-6 py-10 text-slate-50 sm:px-10 sm:py-12"
    >
      {bgImageUrl ? (
        <img
          src={bgImageUrl}
          alt=""
          aria-hidden="true"
          loading="lazy"
          decoding="async"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20"
        />
      ) : null}

      <div className="relative z-10 flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-2xl">
          {title ? (
            <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">{title}</h2>
          ) : null}
          {subtitle ? (
            <p className="mt-2.5 text-sm leading-6 text-slate-300 sm:text-base">{subtitle}</p>
          ) : null}
        </div>

        {primaryCta || secondaryCta ? (
          <div className="flex shrink-0 flex-wrap items-center gap-3">
            {primaryCta ? <CtaButton cta={primaryCta} variant="primary" onDark /> : null}
            {secondaryCta ? <CtaButton cta={secondaryCta} variant="secondary" onDark /> : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// 首页空区块欢迎引导卡与 10 类受控分发入口
// ---------------------------------------------------------------------------

function EmptyHomeWelcome({
  bootstrap,
  scope,
  defaultLocale,
  messages,
}: {
  readonly bootstrap?: PortalBootstrapVO;
  readonly scope: RouteScope;
  readonly defaultLocale: string;
  readonly messages: Readonly<PortalUiMessages>;
}) {
  const siteName = bootstrap?.siteName?.trim() || 'Portal';
  const tagline =
    bootstrap?.siteTagline?.trim() ||
    bootstrap?.slogan?.trim() ||
    translatePortal(
      messages,
      'portal.home.emptyDesc',
      '当前站点尚未发布首页内容区块，您可以通过下方快捷入口浏览业务频道或联系我们。',
    );
  const welcomePrefix = translatePortal(messages, 'portal.home.emptyTitle', '欢迎访问');
  const productsLabel = translatePortal(messages, 'portal.home.exploreProducts', '浏览产品与方案');
  const docsLabel = translatePortal(messages, 'portal.home.exploreDocs', '查阅帮助文档');
  const contactLabel = translatePortal(messages, 'portal.nav.contact', '联系咨询');

  return (
    <section
      data-portal-home-empty="true"
      className="portal-hero-grid-bg mx-auto max-w-3xl rounded-2xl border border-portal-border bg-portal-surface px-6 py-14 text-center sm:px-10 sm:py-16"
    >
      <p className="text-xs font-semibold uppercase tracking-widest text-portal-primary">
        {welcomePrefix}
      </p>
      <h1 className="mt-3 text-3xl font-bold tracking-tight text-portal-text-primary sm:text-4xl">
        {siteName}
      </h1>
      <p className="mx-auto mt-4 max-w-xl text-sm leading-7 text-portal-text-secondary sm:text-base">
        {tagline}
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link
          to={portalHref(scope, '/products', { defaultLocale })}
          className="inline-flex items-center gap-2 rounded-lg bg-portal-primary px-5 py-2.5 text-sm font-medium text-portal-primary-ink transition-colors hover:bg-portal-primary-hover"
        >
          <span>{productsLabel}</span>
          <ArrowRight aria-hidden="true" className="h-4 w-4" />
        </Link>
        <Link
          to={portalHref(scope, '/docs', { defaultLocale })}
          className="inline-flex items-center gap-2 rounded-lg border border-portal-border-strong bg-portal-surface px-5 py-2.5 text-sm font-medium text-portal-text-primary transition-colors hover:bg-portal-hover"
        >
          <span>{docsLabel}</span>
        </Link>
        {bootstrap?.leadEnabled ? (
          <Link
            to={portalHref(scope, '/contact', { defaultLocale })}
            className="inline-flex items-center gap-2 rounded-lg border border-portal-border bg-portal-canvas px-5 py-2.5 text-sm font-medium text-portal-text-secondary transition-colors hover:text-portal-text-primary"
          >
            <span>{contactLabel}</span>
          </Link>
        ) : null}
      </div>
    </section>
  );
}

function renderSingleBlock(ctx: BlockRenderContext): React.ReactNode {
  const normalizedType = ctx.block.blockType.trim().toLowerCase();
  switch (normalizedType) {
    case 'hero':
      return <HeroBlock {...ctx} />;
    case 'stats':
      return <StatsBlock {...ctx} />;
    case 'features':
      return <FeaturesBlock {...ctx} />;
    case 'products_showcase':
      return <ShowcaseBlock {...ctx} kind="products" />;
    case 'cases_showcase':
      return <ShowcaseBlock {...ctx} kind="cases" />;
    case 'logo_wall':
      return <LogoWallBlock {...ctx} />;
    case 'testimonials':
      return <TestimonialsBlock {...ctx} />;
    case 'news_showcase':
      return <ShowcaseBlock {...ctx} kind="news" />;
    case 'faq':
      return <FaqBlock {...ctx} />;
    case 'cta_banner':
      return <CtaBannerBlock {...ctx} />;
    default:
      // 严守契约：遇不在 10 类白名单内的未知 blockType 静默忽略，绝不抛错崩页
      return null;
  }
}

/**
 * 渲染首页全部已排序的受控结构化区块；无任何可展示区块时平滑呈现运行态站点欢迎空态引导卡。
 */
export function PortalHomeBlocks({
  blocks,
  bootstrap,
  scope,
  messages,
}: PortalHomeBlocksProps) {
  const defaultLocale = bootstrap?.defaultLocale || 'zh-CN';
  const sortedBlocks = sortPortalHomeBlocks(blocks);

  const renderedEntries = sortedBlocks
    .map((block) => ({
      key: block.id || block.blockCode,
      node: renderSingleBlock({ block, scope, defaultLocale, messages }),
    }))
    .filter((entry) => entry.node !== null);

  if (renderedEntries.length === 0) {
    return (
      <EmptyHomeWelcome
        bootstrap={bootstrap}
        scope={scope}
        defaultLocale={defaultLocale}
        messages={messages}
      />
    );
  }

  return (
    <div className="space-y-14 sm:space-y-16 lg:space-y-20">
      {renderedEntries.map((entry) => (
        <div key={entry.key}>{entry.node}</div>
      ))}
    </div>
  );
}
