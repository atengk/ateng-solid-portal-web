import { ArrowRight, BookOpen, Download } from 'lucide-react';
import { data, Link, redirect, type HeadersArgs } from 'react-router';
import type { PortalDocTreeNodeVO } from '~/api/types';
import {
  PortalBreadcrumbs,
  usePortalLayoutContext,
} from '~/components/PortalChannelPrimitives';
import { getBuiltinPortalMessages, translatePortal } from '~/lib/i18n';
import {
  createPortalRouteClient,
  mergePortalRouteHeaders,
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
import type { Route } from './+types/docs';

/**
 * 帮助文档中心入口路由（/docs）：
 * 1. 拉取 `GET /portal/docs/tree`；若存在已发布文档，按深度优先顺序在当前 4 态 `Route Scope` 下
 *    `302` 重定向至首篇文档（完整保留必要查询串）；
 * 2. 若文档树为空，渲染清晰友好的空态引导页与公开资料下载中心入口，绝不抛出报错页。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export interface DocsIndexLoaderData {
  readonly empty: true;
}

/** 深度优先查找目录树中的第一篇已发布文档 Slug */
export function findFirstDocSlug(nodes: readonly PortalDocTreeNodeVO[]): string | null {
  for (const node of nodes) {
    if (Array.isArray(node.docs) && node.docs.length > 0 && node.docs[0]?.slug) {
      return node.docs[0].slug;
    }
    if (Array.isArray(node.children) && node.children.length > 0) {
      const found = findFirstDocSlug(node.children);
      if (found) {
        return found;
      }
    }
  }
  return null;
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

  const pageTitle = translatePortal(messages, 'portal.docs.title', '帮助文档中心');
  const description = translatePortal(
    messages,
    'portal.docs.subtitle',
    '架构说明、接入指南与常见问题技术参考手册。',
  );
  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const homePath = buildCanonicalLocalizedPath('/', currentLocale, defaultLocale);
  const docsPath = buildCanonicalLocalizedPath('/docs', currentLocale, defaultLocale);
  const docsUrl = buildCanonicalAbsoluteUrl(canonicalOrigin, docsPath);

  const jsonLd: PortalJsonLdNode[] = [
    buildCollectionPageJsonLd({
      name: pageTitle,
      description,
      url: docsUrl,
      inLanguage: currentLocale,
    }),
  ];
  const breadcrumb = buildBreadcrumbJsonLd(
    [
      { name: homeLabel, path: homePath },
      { name: pageTitle, path: docsPath },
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
    innerPath: '/docs',
    pageTitle,
    description,
    jsonLd,
  });
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { url, scope, client } = createPortalRouteClient({
    request,
    routeParams: params,
    context,
  });

  try {
    const tree = await client.getDocTree();
    const firstSlug = findFirstDocSlug(tree);
    if (firstSlug) {
      const targetHref = portalHref(scope, `/docs/${encodeURIComponent(firstSlug)}`, {
        search: url.search,
      });
      throw redirect(targetHref, { status: 302 });
    }
    return data<DocsIndexLoaderData>({ empty: true });
  } catch (err) {
    if (err instanceof Response) {
      throw err;
    }
    throwNormalizedPortalContentError(err, '加载帮助文档目录失败');
  }
}

export default function DocsIndexRoute() {
  const { scope, defaultLocale, messages } = usePortalLayoutContext();

  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const docsTitle = translatePortal(messages, 'portal.docs.title', '帮助文档中心');
  const emptyTitle = translatePortal(messages, 'portal.docs.emptyTitle', '暂无已发布的帮助文档');
  const emptyDesc = translatePortal(
    messages,
    'portal.docs.emptyDesc',
    '当前语种尚未发布技术文档，您可以前往公开资料下载中心获取白皮书或返回首页。',
  );
  const goDownloads = translatePortal(messages, 'portal.docs.goDownloads', '前往资料下载中心');
  const backHome = translatePortal(messages, 'portal.action.backHome', '返回首页');

  return (
    <div data-portal-channel="docs-empty" className="mx-auto max-w-3xl">
      <PortalBreadcrumbs
        items={[
          { label: homeLabel, href: portalHref(scope, '/', { defaultLocale }) },
          { label: docsTitle },
        ]}
      />

      <section className="flex flex-col items-center rounded-2xl border border-portal-border bg-portal-surface px-6 py-16 text-center sm:px-10">
        <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-portal-primary-border bg-portal-primary-soft text-portal-primary">
          <BookOpen aria-hidden="true" className="h-6 w-6" />
        </div>
        <h1 className="mt-5 text-2xl font-bold tracking-tight text-portal-text-primary sm:text-3xl">
          {emptyTitle}
        </h1>
        <p className="mt-3 max-w-lg text-sm leading-6 text-portal-text-secondary">{emptyDesc}</p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link
            to={portalHref(scope, '/downloads', { defaultLocale })}
            className="inline-flex items-center gap-2 rounded-lg bg-portal-primary px-5 py-2.5 text-sm font-medium text-portal-primary-ink transition-colors hover:bg-portal-primary-hover"
          >
            <Download aria-hidden="true" className="h-4 w-4" />
            <span>{goDownloads}</span>
          </Link>
          <Link
            to={portalHref(scope, '/', { defaultLocale })}
            className="inline-flex items-center gap-2 rounded-lg border border-portal-border-strong bg-portal-surface px-5 py-2.5 text-sm font-medium text-portal-text-primary transition-colors hover:bg-portal-hover"
          >
            <span>{backHome}</span>
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </div>
      </section>
    </div>
  );
}
