import { Dialog } from '@base-ui/react/dialog';
import { clsx } from 'clsx';
import { BookOpen, ChevronDown, Download, ListTree, X } from 'lucide-react';
import { useState } from 'react';
import { data, Link, type HeadersArgs } from 'react-router';
import type { PortalDocTreeNodeVO, PortalEntryDetailVO } from '~/api/types';
import {
  PortalBreadcrumbs,
  PortalPrevNextNav,
  PortalTocAside,
  usePortalLayoutContext,
} from '~/components/PortalChannelPrimitives';
import { SafeMarkdownView } from '~/components/SafeMarkdownView';
import { getBuiltinPortalMessages, translatePortal, type PortalUiMessages } from '~/lib/i18n';
import { compileMarkdownToSafeHast } from '~/lib/markdown.server';
import { formatPortalDate } from '~/lib/portal-content';
import {
  createPortalRouteClient,
  mergePortalRouteHeaders,
  PORTAL_NOINDEX_HEADER,
  PORTAL_PRIVATE_NO_STORE,
  throwNormalizedPortalContentError,
} from '~/lib/portal-route.server';
import { portalHref, type RouteScope } from '~/lib/route-scope';
import type { CompiledMarkdownResult } from '~/lib/safe-hast';
import {
  buildBreadcrumbJsonLd,
  buildCanonicalAbsoluteUrl,
  buildCanonicalLocalizedPath,
  buildPortalMeta,
  buildTechArticleJsonLd,
  extractPortalLayoutMatch,
  type PortalJsonLdNode,
} from '~/lib/seo';
import type { Route } from './+types/docs-detail';

/**
 * 三栏开发者帮助文档阅读器路由（/docs/:slug）：
 * 1. 并行请求 `GET /portal/docs/tree` 与 `GET /portal/entries/DOC/:slug`（含 ENTRY 草稿预览令牌）；
 * 2. 当携带 `previewToken` 预览草稿（或站点处于维护下线态）时，捕获 `getDocTree()` 异常降级为空树，
 *    保障草稿正文阅读绝不白屏；
 * 3. 三栏响应式架构：左栏粘性多级可折叠目录树（兼容后端合成的未分类 `general` 节点 + 资料下载引流卡，
 *    移动端经 `@base-ui/react/dialog` 无障碍抽屉唤出）、中栏安全正文与代码复制及上下篇、右栏粘性本页目录 TOC；
 * 4. 输出 `TechArticle` + `BreadcrumbList` 原生转义 JSON-LD。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export interface DocsDetailLoaderData {
  readonly docTree: readonly PortalDocTreeNodeVO[];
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

  const innerPath = entry ? `/docs/${encodeURIComponent(entry.slug)}` : '/docs';
  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const docsLabel = translatePortal(messages, 'portal.docs.title', '帮助文档中心');
  const homePath = buildCanonicalLocalizedPath('/', currentLocale, defaultLocale);
  const docsPath = buildCanonicalLocalizedPath('/docs', currentLocale, defaultLocale);
  const detailPath = buildCanonicalLocalizedPath(innerPath, currentLocale, defaultLocale);
  const detailUrl = buildCanonicalAbsoluteUrl(canonicalOrigin, detailPath);

  const jsonLd: PortalJsonLdNode[] = [];
  if (entry) {
    jsonLd.push(
      buildTechArticleJsonLd({
        headline: entry.seoTitle?.trim() || entry.title,
        description: entry.seoDescription?.trim() || entry.summary,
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
        { name: docsLabel, path: docsPath },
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
    pageTitle: entry?.title || docsLabel,
    seoTitle: entry?.seoTitle,
    description: entry?.seoDescription || entry?.summary,
    keywords: entry?.seoKeywords,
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
    throwNormalizedPortalContentError(null, '文档标识缺失');
  }

  // 携带 previewToken 时目录树异常（例如站点维护中 131002）安全降级为空树，避免阻断草稿正文预览
  const docTreePromise = client.getDocTree().catch((treeErr) => {
    if (previewToken) {
      return [] as PortalDocTreeNodeVO[];
    }
    throw treeErr;
  });

  try {
    const [docTree, entry] = await Promise.all([
      docTreePromise,
      client.getEntryDetail('DOC', slug),
    ]);

    const compiled = await compileMarkdownToSafeHast(entry.contentMd);
    const responseHeaders = new Headers();
    if (entry.previewMode || previewToken) {
      responseHeaders.set('Cache-Control', PORTAL_PRIVATE_NO_STORE);
      responseHeaders.set('X-Robots-Tag', PORTAL_NOINDEX_HEADER);
    }
    return data<DocsDetailLoaderData>(
      { docTree, entry, compiled },
      { headers: responseHeaders },
    );
  } catch (err) {
    throwNormalizedPortalContentError(err, '加载帮助文档详情失败');
  }
}

// ---------------------------------------------------------------------------
// 递归多级可折叠文档目录树（兼容后端合成 general 未分类节点 + 底部资料下载引流卡）
// ---------------------------------------------------------------------------

function DocTreeBranch({
  node,
  activeSlug,
  scope,
  defaultLocale,
  depth = 0,
  onSelect,
}: {
  readonly node: PortalDocTreeNodeVO;
  readonly activeSlug: string;
  readonly scope: RouteScope;
  readonly defaultLocale: string;
  readonly depth?: number;
  readonly onSelect?: () => void;
}) {
  const hasDocs = Array.isArray(node.docs) && node.docs.length > 0;
  const hasChildren = Array.isArray(node.children) && node.children.length > 0;
  if (!hasDocs && !hasChildren) {
    return null;
  }

  return (
    <details
      open
      data-portal-doc-category={node.code}
      className={clsx('group/tree', depth > 0 && 'ml-3 border-l border-portal-border-light pl-2.5')}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs font-semibold text-portal-text-secondary transition-colors hover:bg-portal-hover hover:text-portal-text-primary [&::-webkit-details-marker]:hidden">
        <span className="truncate">{node.name}</span>
        <ChevronDown
          aria-hidden="true"
          className="h-3.5 w-3.5 shrink-0 -rotate-90 opacity-70 transition-transform duration-150 group-open/tree:rotate-0 motion-reduce:transition-none"
        />
      </summary>

      <div className="mt-1 space-y-0.5 pl-1">
        {node.docs.map((doc) => {
          const isCurrent = doc.slug.toLowerCase() === activeSlug.toLowerCase();
          const href = portalHref(scope, `/docs/${encodeURIComponent(doc.slug)}`, {
            defaultLocale,
          });
          return (
            <Link
              key={doc.id || doc.slug}
              to={href}
              aria-current={isCurrent ? 'page' : undefined}
              onClick={onSelect}
              className={clsx(
                'block truncate rounded-md px-2.5 py-1.5 text-xs transition-colors',
                isCurrent
                  ? 'bg-portal-primary-soft font-semibold text-portal-primary'
                  : 'text-portal-text-regular hover:bg-portal-hover hover:text-portal-text-primary',
              )}
            >
              {doc.title}
            </Link>
          );
        })}

        {hasChildren
          ? node.children.map((child) => (
              <DocTreeBranch
                key={child.categoryId || child.code}
                node={child}
                activeSlug={activeSlug}
                scope={scope}
                defaultLocale={defaultLocale}
                depth={depth + 1}
                onSelect={onSelect}
              />
            ))
          : null}
      </div>
    </details>
  );
}

function DocsSidebarContent({
  docTree,
  activeSlug,
  scope,
  defaultLocale,
  messages,
  onSelect,
}: {
  readonly docTree: readonly PortalDocTreeNodeVO[];
  readonly activeSlug: string;
  readonly scope: RouteScope;
  readonly defaultLocale: string;
  readonly messages: Readonly<PortalUiMessages>;
  readonly onSelect?: () => void;
}) {
  const treeLabel = translatePortal(messages, 'portal.docs.treeLabel', '文档目录树');
  const downloadsTitle = translatePortal(
    messages,
    'portal.docs.downloadsCardTitle',
    '白皮书与离线手册',
  );
  const downloadsDesc = translatePortal(
    messages,
    'portal.docs.downloadsCardDesc',
    '下载完整架构白皮书、部署指南与安全基线文档。',
  );
  const goDownloads = translatePortal(messages, 'portal.docs.goDownloads', '前往资料下载中心');

  return (
    <div className="space-y-5">
      {docTree.length > 0 ? (
        <nav aria-label={treeLabel} className="space-y-2">
          {docTree.map((node) => (
            <DocTreeBranch
              key={node.categoryId || node.code}
              node={node}
              activeSlug={activeSlug}
              scope={scope}
              defaultLocale={defaultLocale}
              onSelect={onSelect}
            />
          ))}
        </nav>
      ) : null}

      {/* 底部公开资料下载中心引流卡 */}
      <div className="rounded-xl border border-portal-border bg-portal-canvas p-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-portal-text-primary">
          <Download aria-hidden="true" className="h-3.5 w-3.5 text-portal-primary" />
          <span>{downloadsTitle}</span>
        </div>
        <p className="mt-1.5 text-xs leading-5 text-portal-text-secondary">{downloadsDesc}</p>
        <Link
          to={portalHref(scope, '/downloads', { defaultLocale })}
          onClick={onSelect}
          className="mt-3 inline-flex items-center text-xs font-semibold text-portal-primary hover:text-portal-primary-hover"
        >
          {goDownloads} →
        </Link>
      </div>
    </div>
  );
}

export default function DocsDetailRoute({ loaderData }: Route.ComponentProps) {
  const { scope, defaultLocale, messages } = usePortalLayoutContext();
  const { docTree, entry, compiled } = loaderData;
  const [mobileTreeOpen, setMobileTreeOpen] = useState(false);

  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const docsTitle = translatePortal(messages, 'portal.docs.title', '帮助文档中心');
  const openTreeLabel = translatePortal(messages, 'portal.docs.openTree', '打开文档目录');
  const closeTreeLabel = translatePortal(messages, 'portal.docs.closeTree', '关闭文档目录');
  const tocTitle = translatePortal(messages, 'portal.common.tocTitle', '本页目录');
  const updatedLabel = translatePortal(messages, 'portal.common.updatedAt', '更新于');
  const copyLabel = translatePortal(messages, 'portal.code.copy', '复制代码');
  const copiedLabel = translatePortal(messages, 'portal.code.copied', '已复制');
  const copyFailedLabel = translatePortal(messages, 'portal.code.copyFailed', '复制失败');
  const updatedDate = formatPortalDate(entry.updateTime ?? entry.publishTime);

  return (
    <div data-portal-detail="doc">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <PortalBreadcrumbs
          items={[
            { label: homeLabel, href: portalHref(scope, '/', { defaultLocale }) },
            { label: docsTitle, href: portalHref(scope, '/docs', { defaultLocale }) },
            { label: entry.title },
          ]}
        />

        {/* 移动端基于 @base-ui/react Dialog 的无障碍文档目录抽屉 */}
        <Dialog.Root open={mobileTreeOpen} onOpenChange={setMobileTreeOpen}>
          <Dialog.Trigger
            aria-label={openTreeLabel}
            data-portal-docs-mobile-trigger="true"
            className="inline-flex items-center gap-1.5 rounded-lg border border-portal-border-strong bg-portal-surface px-3 py-1.5 text-xs font-medium text-portal-text-primary transition-colors hover:bg-portal-hover lg:hidden"
          >
            <ListTree aria-hidden="true" className="h-3.5 w-3.5 text-portal-primary" />
            <span>{openTreeLabel}</span>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px]" />
            <Dialog.Popup className="fixed inset-y-0 left-0 z-50 flex w-[min(20rem,86vw)] max-w-full flex-col border-r border-portal-border bg-portal-surface shadow-2xl outline-none">
              <div className="flex h-14 items-center justify-between border-b border-portal-border px-4">
                <Dialog.Title className="flex items-center gap-2 text-sm font-semibold text-portal-text-primary">
                  <BookOpen aria-hidden="true" className="h-4 w-4 text-portal-primary" />
                  <span>{docsTitle}</span>
                </Dialog.Title>
                <Dialog.Close
                  aria-label={closeTreeLabel}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-portal-border text-portal-text-secondary hover:text-portal-text-primary"
                >
                  <X aria-hidden="true" className="h-4 w-4" />
                </Dialog.Close>
              </div>
              <div className="flex-1 overflow-y-auto p-4">
                <DocsSidebarContent
                  docTree={docTree}
                  activeSlug={entry.slug}
                  scope={scope}
                  defaultLocale={defaultLocale}
                  messages={messages}
                  onSelect={() => setMobileTreeOpen(false)}
                />
              </div>
            </Dialog.Popup>
          </Dialog.Portal>
        </Dialog.Root>
      </div>

      {/* 三栏阅读器布局：左粘性多级目录树 / 中安全 Markdown 正文 / 右粘性 TOC */}
      <div className="grid gap-8 lg:grid-cols-12">
        <aside
          data-portal-docs-sidebar="true"
          className="hidden min-w-0 lg:col-span-3 lg:block"
        >
          <div className="sticky top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto rounded-xl border border-portal-border bg-portal-surface p-4">
            <DocsSidebarContent
              docTree={docTree}
              activeSlug={entry.slug}
              scope={scope}
              defaultLocale={defaultLocale}
              messages={messages}
            />
          </div>
        </aside>

        <article
          className={clsx(
            'min-w-0 rounded-xl border border-portal-border bg-portal-surface p-6 sm:p-8',
            compiled.toc.length > 0 ? 'lg:col-span-6' : 'lg:col-span-9',
          )}
        >
          <header className="mb-6 border-b border-portal-border-light pb-5">
            {entry.categoryName ? (
              <span className="inline-flex items-center rounded-md border border-portal-primary-border bg-portal-primary-soft px-2.5 py-0.5 text-xs font-medium text-portal-primary">
                {entry.categoryName}
              </span>
            ) : null}
            <h1 className="mt-3 text-2xl font-bold tracking-tight text-portal-text-primary sm:text-3xl">
              {entry.title}
            </h1>
            {entry.summary ? (
              <p className="mt-2.5 text-sm leading-6 text-portal-text-secondary">{entry.summary}</p>
            ) : null}
            {updatedDate ? (
              <p className="mt-3 font-mono text-xs text-portal-text-muted">
                {updatedLabel} {updatedDate}
              </p>
            ) : null}
          </header>

          <SafeMarkdownView
            ast={compiled.ast}
            copyLabel={copyLabel}
            copiedLabel={copiedLabel}
            copyFailedLabel={copyFailedLabel}
          />

          <PortalPrevNextNav
            prevEntry={entry.prevEntry}
            nextEntry={entry.nextEntry}
            basePath="/docs"
            scope={scope}
            defaultLocale={defaultLocale}
            messages={messages}
          />
        </article>

        {compiled.toc.length > 0 ? (
          <div className="hidden min-w-0 lg:col-span-3 lg:block">
            <PortalTocAside toc={compiled.toc} title={tocTitle} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
