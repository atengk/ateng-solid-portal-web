import { Dialog } from '@base-ui/react/dialog';
import { Menu } from '@base-ui/react/menu';
import { clsx } from 'clsx';
import {
  ChevronDown,
  ExternalLink,
  Eye,
  Globe,
  Mail,
  MapPin,
  Menu as MenuIcon,
  MessageSquare,
  Phone,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import type { PortalBootstrapVO, PortalNavVO } from '~/api/types';
import { BRAND_CONFIG } from '~/config/brand';
import { translatePortal, type PortalUiMessages } from '~/lib/i18n';
import { parseRouteScope, portalHref, type RouteScope } from '~/lib/route-scope';
import { isExternalHttpUrl, sanitizeSafeUrl } from '~/lib/safe-hast';
import { buildRuntimeBrandStyle, normalizePortalColorMode } from '~/lib/theme';
import { BrandMark } from './BrandMark';
import { ThemeSwitcher } from './ThemeSwitcher';

/**
 * 门户完整响应式站点页壳（PortalShell）：
 * 1. 顶部草稿预览提示条槽（?previewToken 仅从 URL 读取，绝不落盘 Cookie / Storage，支持一键退出预览）；
 * 2. 吸顶导航栏：双态 Logo、两级导航与 @base-ui/react/menu 下拉（空导航自动回退内置标准 6 项业务入口，
 *    配置任意项即 100% 切换后台树）、站内搜索入口、受 leadEnabled 门控的联系咨询主按钮、保留路径上下文的多语种切换器、
 *    三态主题切换器及基于 @base-ui/react/dialog 的无障碍移动导航抽屉；
 * 3. 双备案合规页脚骨架：站点简介、联系方式、分组页脚导航（空态回退至确定存在的根业务路由组防死链）、
 *    版权声明以及 ICP / 公网安备合规外链。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export interface PortalShellProps {
  readonly bootstrap: PortalBootstrapVO;
  readonly scope: RouteScope;
  readonly messages: Readonly<PortalUiMessages>;
  readonly previewMode?: boolean;
  /** 在根布局未持有 bootstrap（如单段路径站点壳 404）时于壳层根节点兜底应用动态主色变量 */
  readonly applyBrandStyle?: boolean;
  readonly children: ReactNode;
}

const DEFAULT_ICP_URL = 'https://beian.miit.gov.cn/';
const DEFAULT_POLICE_URL = 'https://beian.mps.gov.cn/';

const LOCALE_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  'zh-cn': '简体中文',
  'zh-tw': '繁體中文',
  'en-us': 'English',
  'ja-jp': '日本語',
  'ko-kr': '한국어',
};

/** 构造移除 previewToken 后的线上正式版路径（完整保留路径与其他查询参数） */
export function buildLiveUrlWithoutPreviewToken(pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  params.delete('previewToken');
  const nextSearch = params.toString();
  return nextSearch ? `${pathname}?${nextSearch}` : pathname || '/';
}

function formatLocaleDisplayName(locale: string): string {
  return LOCALE_DISPLAY_NAMES[locale.trim().toLowerCase()] ?? locale;
}

function filterAndSortNavs(navs: readonly PortalNavVO[] | undefined): PortalNavVO[] {
  if (!Array.isArray(navs)) {
    return [];
  }
  return navs
    .filter((item) => item && item.visible !== false)
    .slice()
    .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
}

interface ResolvedNavTarget {
  readonly href: string;
  readonly external: boolean;
  readonly openNewTab: boolean;
}

function resolveNavTarget(
  nav: PortalNavVO,
  scope: RouteScope,
  defaultLocale: string,
): ResolvedNavTarget | null {
  const rawUrl = nav.linkUrl?.trim();
  if (!rawUrl) {
    return null;
  }

  if (nav.linkType === 'EXTERNAL' || isExternalHttpUrl(rawUrl)) {
    const safeExternal = sanitizeSafeUrl(rawUrl, 'href');
    if (!safeExternal) {
      return null;
    }
    return {
      href: safeExternal,
      external: true,
      openNewTab: nav.openNewTab !== false,
    };
  }

  return {
    href: portalHref(scope, rawUrl, { defaultLocale }),
    external: false,
    openNewTab: Boolean(nav.openNewTab),
  };
}

function normalizePathname(raw: string): string {
  const pathOnly = raw.split('?')[0]?.split('#')[0] || '/';
  if (pathOnly.length > 1 && pathOnly.endsWith('/')) {
    return pathOnly.slice(0, -1);
  }
  return pathOnly || '/';
}

function isNavActive(currentPathname: string, targetHref: string, homeHref: string): boolean {
  const current = normalizePathname(currentPathname);
  const target = normalizePathname(targetHref);
  const home = normalizePathname(homeHref);
  // 站点根入口（含 /、/:locale、/s/:siteCode、/s/:siteCode/:locale）严格精确匹配，避免子路径误激活首页
  if (target === home || target === '/') {
    return current === target;
  }
  return current === target || current.startsWith(`${target}/`);
}

/** 构造空页头导航时的内置标准 6 项业务导航，保障全新站点零配置开箱可走通核心业务入口 */
function buildFallbackHeaderNavs(messages: Readonly<PortalUiMessages>): PortalNavVO[] {
  const items: ReadonlyArray<{ id: string; key: string; fallback: string; path: string }> = [
    { id: 'builtin-home', key: 'portal.nav.home', fallback: '首页', path: '/' },
    { id: 'builtin-products', key: 'portal.nav.products', fallback: '产品与方案', path: '/products' },
    { id: 'builtin-cases', key: 'portal.nav.cases', fallback: '客户案例', path: '/cases' },
    { id: 'builtin-news', key: 'portal.nav.news', fallback: '新闻与公告', path: '/news' },
    { id: 'builtin-docs', key: 'portal.nav.docs', fallback: '帮助文档', path: '/docs' },
    { id: 'builtin-downloads', key: 'portal.nav.downloads', fallback: '资料下载', path: '/downloads' },
  ];

  return items.map((item, index) => ({
    id: item.id,
    parentId: '0',
    position: 'HEADER',
    title: translatePortal(messages, item.key, item.fallback),
    linkType: 'INTERNAL',
    linkUrl: item.path,
    openNewTab: false,
    sort: index + 1,
    visible: true,
    children: [],
  }));
}

/** 构造空页脚导航时的 3 组内置根路由链接组（严禁硬链未创建的 /pages/* 单页以防死链） */
function buildFallbackFooterNavs(
  messages: Readonly<PortalUiMessages>,
  leadEnabled: boolean,
): PortalNavVO[] {
  const makeChild = (
    id: string,
    parentId: string,
    key: string,
    fallback: string,
    path: string,
    sort: number,
  ): PortalNavVO => ({
    id,
    parentId,
    position: 'FOOTER',
    title: translatePortal(messages, key, fallback),
    linkType: 'INTERNAL',
    linkUrl: path,
    openNewTab: false,
    sort,
    visible: true,
    children: [],
  });

  const connectChildren: PortalNavVO[] = [
    makeChild('builtin-footer-news', 'builtin-footer-connect', 'portal.nav.news', '新闻与公告', '/news', 1),
  ];
  if (leadEnabled) {
    connectChildren.push(
      makeChild('builtin-footer-contact', 'builtin-footer-connect', 'portal.nav.contact', '联系咨询', '/contact', 2),
    );
  }

  return [
    {
      id: 'builtin-footer-solutions',
      parentId: '0',
      position: 'FOOTER',
      title: translatePortal(messages, 'portal.footer.solutionsGroup', '产品与案例'),
      linkType: 'GROUP',
      linkUrl: null,
      openNewTab: false,
      sort: 1,
      visible: true,
      children: [
        makeChild('builtin-footer-products', 'builtin-footer-solutions', 'portal.nav.products', '产品与方案', '/products', 1),
        makeChild('builtin-footer-cases', 'builtin-footer-solutions', 'portal.nav.cases', '客户案例', '/cases', 2),
      ],
    },
    {
      id: 'builtin-footer-resources',
      parentId: '0',
      position: 'FOOTER',
      title: translatePortal(messages, 'portal.footer.resourcesGroup', '文档与资源'),
      linkType: 'GROUP',
      linkUrl: null,
      openNewTab: false,
      sort: 2,
      visible: true,
      children: [
        makeChild('builtin-footer-docs', 'builtin-footer-resources', 'portal.nav.docs', '帮助文档', '/docs', 1),
        makeChild('builtin-footer-downloads', 'builtin-footer-resources', 'portal.nav.downloads', '资料下载', '/downloads', 2),
        makeChild('builtin-footer-search', 'builtin-footer-resources', 'portal.nav.search', '站内搜索', '/search', 3),
      ],
    },
    {
      id: 'builtin-footer-connect',
      parentId: '0',
      position: 'FOOTER',
      title: translatePortal(messages, 'portal.footer.connectGroup', '动态与联系'),
      linkType: 'GROUP',
      linkUrl: null,
      openNewTab: false,
      sort: 3,
      visible: true,
      children: connectChildren,
    },
  ];
}

export function PortalShell({
  bootstrap,
  scope,
  messages,
  previewMode = false,
  applyBrandStyle = false,
  children,
}: PortalShellProps) {
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const brandName = bootstrap.siteName?.trim() || BRAND_CONFIG.shortName;
  const defaultLocale = bootstrap.defaultLocale || 'zh-CN';
  const currentLocale = bootstrap.currentLocale || defaultLocale;
  const defaultColorMode = normalizePortalColorMode(bootstrap.defaultColorMode);
  const homeHref = portalHref(scope, '/', { defaultLocale });
  const searchHref = portalHref(scope, '/search', { defaultLocale });
  const contactHref = portalHref(scope, '/contact', { defaultLocale });

  // 仅从 URL 查询串读取 previewToken，严禁写入 Cookie 或任何本地存储
  const urlSearchParams = new URLSearchParams(location.search);
  const hasUrlPreviewToken = Boolean(urlSearchParams.get('previewToken')?.trim());
  const isPreviewActive = Boolean(previewMode || bootstrap.previewMode || hasUrlPreviewToken);
  const exitPreviewHref = buildLiveUrlWithoutPreviewToken(location.pathname, location.search);

  // 保留当前业务内层路径与查询串，供多语种切换器遵循 RouteScope 构造目标地址
  const { innerPath } = parseRouteScope(location.pathname);
  const enabledLocales =
    Array.isArray(bootstrap.enabledLocales) && bootstrap.enabledLocales.length > 0
      ? bootstrap.enabledLocales
      : [currentLocale];

  const configuredHeaderNavs = filterAndSortNavs(bootstrap.headerNavs);
  const configuredFooterNavs = filterAndSortNavs(bootstrap.footerNavs);
  // 后台一旦配置任意页头/页脚可见项即 100% 切为后台树；空数组时回退至内置标准业务路由
  const effectiveHeaderNavs =
    configuredHeaderNavs.length > 0 ? configuredHeaderNavs : buildFallbackHeaderNavs(messages);
  const effectiveFooterNavs =
    configuredFooterNavs.length > 0
      ? configuredFooterNavs.slice(0, 3)
      : buildFallbackFooterNavs(messages, Boolean(bootstrap.leadEnabled));

  const mainNavLabel = translatePortal(messages, 'portal.nav.mainLabel', '主导航');
  const mobileNavLabel = translatePortal(messages, 'portal.nav.mobileLabel', '移动端主导航');
  const skipToContentLabel = translatePortal(messages, 'portal.nav.skipToContent', '跳至正文内容');
  const searchLabel = translatePortal(messages, 'portal.nav.search', '站内搜索');
  const contactLabel = translatePortal(messages, 'portal.nav.contact', '联系咨询');
  const menuOpenLabel = translatePortal(messages, 'portal.nav.menuOpen', '打开导航菜单');
  const menuCloseLabel = translatePortal(messages, 'portal.nav.menuClose', '关闭导航菜单');
  const localeSwitchLabel = translatePortal(messages, 'portal.locale.switch', '切换语言');
  const previewBannerText = translatePortal(
    messages,
    'portal.preview.banner',
    '当前处于草稿预览模式，页面未缓存且禁止搜索引擎收录',
  );
  const previewExitText = translatePortal(messages, 'portal.preview.exit', '退出预览');

  const safeIcpHref = sanitizeSafeUrl(bootstrap.icpUrl, 'href') ?? DEFAULT_ICP_URL;
  const safePoliceHref = sanitizeSafeUrl(bootstrap.policeUrl, 'href') ?? DEFAULT_POLICE_URL;
  const fallbackBrandStyle = applyBrandStyle
    ? buildRuntimeBrandStyle(bootstrap.themePrimaryColor)
    : undefined;

  return (
    <div
      style={fallbackBrandStyle}
      className="flex min-h-dvh flex-col bg-portal-bg text-portal-text-regular"
    >
      <a
        href="#portal-main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-portal-primary focus:px-3 focus:py-2 focus:text-xs focus:font-medium focus:text-white focus:shadow-lg"
      >
        {skipToContentLabel}
      </a>
      {/* 1. 草稿预览提示条槽（仅预览态渲染，零 Cookie / Storage 持久化） */}
      {isPreviewActive ? (
        <div
          role="status"
          data-portal-preview-banner="true"
          className="border-b border-portal-border bg-portal-warning-soft text-portal-warning"
        >
          <div className="mx-auto flex max-w-[var(--solid-portal-max-w)] flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs sm:px-6">
            <span className="inline-flex items-center gap-2 font-medium">
              <Eye aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              <span>{previewBannerText}</span>
            </span>
            <Link
              to={exitPreviewHref}
              reloadDocument
              className="inline-flex items-center rounded border border-portal-warning/30 bg-portal-surface px-2.5 py-1 text-xs font-medium text-portal-warning transition-colors hover:bg-portal-hover"
            >
              {previewExitText}
            </Link>
          </div>
        </div>
      ) : null}

      {/* 2. 顶部吸顶站点导航栏 */}
      <header className="sticky top-0 z-40 border-b border-portal-border bg-portal-surface/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-[var(--solid-portal-max-w)] items-center justify-between gap-4 px-4 sm:px-6">
          {/* 站点品牌主标 */}
          <Link to={homeHref} className="flex min-w-0 items-center gap-2.5">
            <BrandMark
              logoUrl={bootstrap.logoUrl}
              darkLogoUrl={bootstrap.darkLogoUrl}
              siteName={brandName}
            />
            <span className="truncate text-base font-semibold tracking-tight text-portal-text-primary">
              {brandName}
            </span>
          </Link>

          {/* 桌面端两级主导航 */}
          <nav aria-label={mainNavLabel} className="hidden items-center gap-1 md:flex">
            {effectiveHeaderNavs.map((nav) => {
              const visibleChildren = filterAndSortNavs(nav.children);
              if (visibleChildren.length > 0) {
                return (
                  <Menu.Root key={nav.id}>
                    <Menu.Trigger className="inline-flex items-center gap-1 rounded-md px-3 py-2 text-sm font-medium text-portal-text-secondary transition-colors hover:bg-portal-hover hover:text-portal-text-primary data-[popup-open]:bg-portal-hover data-[popup-open]:text-portal-text-primary">
                      <span>{nav.title}</span>
                      <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 opacity-75" />
                    </Menu.Trigger>
                    <Menu.Portal>
                      <Menu.Positioner sideOffset={6} align="start" className="z-50">
                        <Menu.Popup className="min-w-44 rounded-lg border border-portal-border bg-portal-elevated p-1 shadow-lg">
                          {visibleChildren.map((child) => {
                            const resolved = resolveNavTarget(child, scope, defaultLocale);
                            if (!resolved) {
                              return null;
                            }
                            if (resolved.external) {
                              return (
                                <Menu.LinkItem
                                  key={child.id}
                                  closeOnClick
                                  href={resolved.href}
                                  target={resolved.openNewTab ? '_blank' : undefined}
                                  rel={resolved.openNewTab ? 'noopener noreferrer' : undefined}
                                  className="flex items-center justify-between gap-2 rounded-md px-3 py-2 text-sm text-portal-text-regular outline-none transition-colors data-[highlighted]:bg-portal-subtle data-[highlighted]:text-portal-text-primary"
                                >
                                  <span>{child.title}</span>
                                  <ExternalLink aria-hidden="true" className="h-3.5 w-3.5 opacity-60" />
                                </Menu.LinkItem>
                              );
                            }
                            return (
                              <Menu.LinkItem
                                key={child.id}
                                closeOnClick
                                render={<Link to={resolved.href} />}
                                className="block rounded-md px-3 py-2 text-sm text-portal-text-regular outline-none transition-colors data-[highlighted]:bg-portal-subtle data-[highlighted]:text-portal-text-primary"
                              >
                                {child.title}
                              </Menu.LinkItem>
                            );
                          })}
                        </Menu.Popup>
                      </Menu.Positioner>
                    </Menu.Portal>
                  </Menu.Root>
                );
              }

              const resolved = resolveNavTarget(nav, scope, defaultLocale);
              if (!resolved) {
                return null;
              }
              if (resolved.external) {
                return (
                  <a
                    key={nav.id}
                    href={resolved.href}
                    target={resolved.openNewTab ? '_blank' : undefined}
                    rel={resolved.openNewTab ? 'noopener noreferrer' : undefined}
                    className="inline-flex items-center gap-1 rounded-md px-3 py-2 text-sm font-medium text-portal-text-secondary transition-colors hover:bg-portal-hover hover:text-portal-text-primary"
                  >
                    <span>{nav.title}</span>
                    <ExternalLink aria-hidden="true" className="h-3.5 w-3.5 opacity-60" />
                  </a>
                );
              }
              const active = isNavActive(location.pathname, resolved.href, homeHref);
              return (
                <Link
                  key={nav.id}
                  to={resolved.href}
                  aria-current={active ? 'page' : undefined}
                  className={clsx(
                    'rounded-md px-3 py-2 text-sm font-medium transition-colors',
                    active
                      ? 'bg-portal-primary-soft text-portal-primary'
                      : 'text-portal-text-secondary hover:bg-portal-hover hover:text-portal-text-primary',
                  )}
                >
                  {nav.title}
                </Link>
              );
            })}
          </nav>

          {/* 右侧工具区：站内搜索 + 语种切换 + 三态主题切换 + 联系咨询主按钮 + 移动导航抽屉 */}
          <div className="flex items-center gap-2">
            <Link
              to={searchHref}
              aria-label={searchLabel}
              title={searchLabel}
              data-portal-header-search="true"
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-portal-border bg-portal-surface text-portal-text-secondary transition-colors hover:border-portal-border-strong hover:bg-portal-hover hover:text-portal-text-primary"
            >
              <Search aria-hidden="true" className="h-4 w-4" />
            </Link>
            {enabledLocales.length > 1 ? (
              <Menu.Root>
                <Menu.Trigger
                  aria-label={localeSwitchLabel}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border border-portal-border bg-portal-surface px-2.5 text-xs font-medium text-portal-text-secondary transition-colors hover:border-portal-border-strong hover:text-portal-text-primary"
                >
                  <Globe aria-hidden="true" className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{formatLocaleDisplayName(currentLocale)}</span>
                  <span className="font-mono uppercase sm:hidden">{currentLocale.split('-')[0]}</span>
                </Menu.Trigger>
                <Menu.Portal>
                  <Menu.Positioner sideOffset={6} align="end" className="z-50">
                    <Menu.Popup className="min-w-36 rounded-lg border border-portal-border bg-portal-elevated p-1 shadow-lg">
                      {enabledLocales.map((locale) => {
                        const targetHref = portalHref(scope, innerPath, {
                          defaultLocale,
                          overrideLocale: locale,
                          search: location.search,
                        });
                        const isCurrent = locale.toLowerCase() === currentLocale.toLowerCase();
                        return (
                          <Menu.LinkItem
                            key={locale}
                            closeOnClick
                            render={<Link to={targetHref} />}
                            aria-current={isCurrent ? 'true' : undefined}
                            className={clsx(
                              'flex items-center justify-between gap-2 rounded-md px-2.5 py-2 text-xs outline-none transition-colors data-[highlighted]:bg-portal-subtle',
                              isCurrent
                                ? 'font-semibold text-portal-primary'
                                : 'text-portal-text-regular',
                            )}
                          >
                            <span>{formatLocaleDisplayName(locale)}</span>
                            <span className="font-mono text-[11px] text-portal-text-muted">
                              {locale}
                            </span>
                          </Menu.LinkItem>
                        );
                      })}
                    </Menu.Popup>
                  </Menu.Positioner>
                </Menu.Portal>
              </Menu.Root>
            ) : null}

            <ThemeSwitcher
              defaultColorMode={defaultColorMode}
              messages={messages}
              variant="menu"
              className="hidden sm:inline-flex"
            />

            {bootstrap.leadEnabled ? (
              <Link
                to={contactHref}
                data-portal-header-contact="true"
                className="hidden h-9 items-center gap-1.5 rounded-md bg-portal-primary px-3.5 text-xs font-medium text-white shadow-xs transition-colors hover:bg-portal-primary-hover md:inline-flex"
              >
                <MessageSquare aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <span>{contactLabel}</span>
              </Link>
            ) : null}

            {/* 基于 @base-ui/react/dialog 的无障碍移动导航抽屉 */}
            <Dialog.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
              <Dialog.Trigger
                aria-label={menuOpenLabel}
                className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-portal-border bg-portal-surface text-portal-text-secondary transition-colors hover:border-portal-border-strong hover:text-portal-text-primary md:hidden"
              >
                <MenuIcon aria-hidden="true" className="h-4 w-4" />
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px]" />
                <Dialog.Popup className="fixed inset-y-0 right-0 z-50 flex w-[min(20rem,86vw)] max-w-full flex-col border-l border-portal-border bg-portal-surface shadow-2xl outline-none">
                  <div className="flex h-16 items-center justify-between border-b border-portal-border px-4">
                    <Dialog.Title className="flex items-center gap-2 text-sm font-semibold text-portal-text-primary">
                      <BrandMark
                        logoUrl={bootstrap.logoUrl}
                        darkLogoUrl={bootstrap.darkLogoUrl}
                        siteName={brandName}
                      />
                      <span className="truncate">{brandName}</span>
                    </Dialog.Title>
                    <Dialog.Close
                      aria-label={menuCloseLabel}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-portal-border text-portal-text-secondary transition-colors hover:text-portal-text-primary"
                    >
                      <X aria-hidden="true" className="h-4 w-4" />
                    </Dialog.Close>
                  </div>

                  <div className="flex-1 space-y-6 overflow-y-auto px-4 py-5">
                    <nav aria-label={mobileNavLabel} className="space-y-1">
                      {effectiveHeaderNavs.map((nav) => {
                        const visibleChildren = filterAndSortNavs(nav.children);
                        if (visibleChildren.length > 0) {
                          return (
                            <div key={nav.id} className="space-y-1 py-1">
                              <p className="px-3 text-xs font-semibold uppercase tracking-wider text-portal-text-muted">
                                {nav.title}
                              </p>
                              <div className="space-y-0.5 pl-2">
                                {visibleChildren.map((child) => {
                                  const resolved = resolveNavTarget(child, scope, defaultLocale);
                                  if (!resolved) {
                                    return null;
                                  }
                                  if (resolved.external) {
                                    return (
                                      <a
                                        key={child.id}
                                        href={resolved.href}
                                        target={resolved.openNewTab ? '_blank' : undefined}
                                        rel={resolved.openNewTab ? 'noopener noreferrer' : undefined}
                                        onClick={() => setDrawerOpen(false)}
                                        className="flex items-center justify-between rounded-md px-3 py-2 text-sm text-portal-text-regular hover:bg-portal-hover"
                                      >
                                        <span>{child.title}</span>
                                        <ExternalLink aria-hidden="true" className="h-3.5 w-3.5 opacity-60" />
                                      </a>
                                    );
                                  }
                                  return (
                                    <Link
                                      key={child.id}
                                      to={resolved.href}
                                      onClick={() => setDrawerOpen(false)}
                                      className="block rounded-md px-3 py-2 text-sm text-portal-text-regular hover:bg-portal-hover"
                                    >
                                      {child.title}
                                    </Link>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        }

                        const resolved = resolveNavTarget(nav, scope, defaultLocale);
                        if (!resolved) {
                          return null;
                        }
                        if (resolved.external) {
                          return (
                            <a
                              key={nav.id}
                              href={resolved.href}
                              target={resolved.openNewTab ? '_blank' : undefined}
                              rel={resolved.openNewTab ? 'noopener noreferrer' : undefined}
                              onClick={() => setDrawerOpen(false)}
                              className="flex items-center justify-between rounded-md px-3 py-2 text-sm font-medium text-portal-text-regular hover:bg-portal-hover"
                            >
                              <span>{nav.title}</span>
                              <ExternalLink aria-hidden="true" className="h-3.5 w-3.5 opacity-60" />
                            </a>
                          );
                        }
                        const active = isNavActive(location.pathname, resolved.href, homeHref);
                        return (
                          <Link
                            key={nav.id}
                            to={resolved.href}
                            aria-current={active ? 'page' : undefined}
                            onClick={() => setDrawerOpen(false)}
                            className={clsx(
                              'block rounded-md px-3 py-2 text-sm font-medium transition-colors',
                              active
                                ? 'bg-portal-primary-soft text-portal-primary'
                                : 'text-portal-text-regular hover:bg-portal-hover',
                            )}
                          >
                            {nav.title}
                          </Link>
                        );
                      })}
                    </nav>

                    {/* 移动抽屉快捷入口：站内搜索与受 leadEnabled 门控的联系咨询主按钮 */}
                    <div className="space-y-2 border-t border-portal-border pt-4">
                      <Link
                        to={searchHref}
                        data-portal-drawer-search="true"
                        onClick={() => setDrawerOpen(false)}
                        className="flex items-center justify-center gap-2 rounded-md border border-portal-border bg-portal-canvas px-3 py-2 text-sm font-medium text-portal-text-secondary transition-colors hover:border-portal-border-strong hover:bg-portal-hover hover:text-portal-text-primary"
                      >
                        <Search aria-hidden="true" className="h-4 w-4" />
                        <span>{searchLabel}</span>
                      </Link>
                      {bootstrap.leadEnabled ? (
                        <Link
                          to={contactHref}
                          data-portal-drawer-contact="true"
                          onClick={() => setDrawerOpen(false)}
                          className="flex items-center justify-center gap-2 rounded-md bg-portal-primary px-3 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-portal-primary-hover"
                        >
                          <MessageSquare aria-hidden="true" className="h-4 w-4" />
                          <span>{contactLabel}</span>
                        </Link>
                      ) : null}
                    </div>

                    {enabledLocales.length > 1 ? (
                      <div className="space-y-2 border-t border-portal-border pt-4">
                        <p className="text-xs font-semibold text-portal-text-muted">
                          {localeSwitchLabel}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {enabledLocales.map((locale) => {
                            const targetHref = portalHref(scope, innerPath, {
                              defaultLocale,
                              overrideLocale: locale,
                              search: location.search,
                            });
                            const active = locale.toLowerCase() === currentLocale.toLowerCase();
                            return (
                              <Link
                                key={locale}
                                to={targetHref}
                                onClick={() => setDrawerOpen(false)}
                                className={clsx(
                                  'rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors',
                                  active
                                    ? 'border-portal-primary-border bg-portal-primary-soft text-portal-primary'
                                    : 'border-portal-border text-portal-text-secondary hover:text-portal-text-primary',
                                )}
                              >
                                {formatLocaleDisplayName(locale)}
                              </Link>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}

                    <div className="space-y-2 border-t border-portal-border pt-4">
                      <ThemeSwitcher
                        defaultColorMode={defaultColorMode}
                        messages={messages}
                        variant="segmented"
                      />
                    </div>
                  </div>
                </Dialog.Popup>
              </Dialog.Portal>
            </Dialog.Root>
          </div>
        </div>
      </header>

      {/* 3. 主内容区 */}
      <main
        id="portal-main-content"
        className="mx-auto w-full max-w-[var(--solid-portal-max-w)] flex-1 px-4 py-8 sm:px-6 lg:py-12"
      >
        {children}
      </main>

      {/* 4. 双备案合规页脚骨架 */}
      <footer className="border-t border-portal-border bg-portal-canvas">
        <div className="mx-auto max-w-[var(--solid-portal-max-w)] px-4 py-10 sm:px-6">
          <div className="grid gap-8 md:grid-cols-12">
            {/* 品牌摘要与联系方式 */}
            <div className="space-y-3 md:col-span-5">
              <Link to={homeHref} className="inline-flex items-center gap-2.5">
                <BrandMark
                  logoUrl={bootstrap.logoUrl}
                  darkLogoUrl={bootstrap.darkLogoUrl}
                  siteName={brandName}
                />
                <span className="text-sm font-semibold text-portal-text-primary">{brandName}</span>
              </Link>
              <p className="max-w-sm text-xs leading-6 text-portal-text-secondary">
                {bootstrap.footerSummary ||
                  bootstrap.siteTagline ||
                  bootstrap.slogan ||
                  BRAND_CONFIG.metaDescription}
              </p>
              {(bootstrap.contactEmail || bootstrap.contactPhone || bootstrap.contactAddress) ? (
                <ul className="space-y-1.5 pt-1 text-xs text-portal-text-muted">
                  {bootstrap.contactEmail ? (
                    <li className="flex items-center gap-2">
                      <Mail aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                      <a
                        href={`mailto:${bootstrap.contactEmail}`}
                        className="hover:text-portal-text-primary"
                      >
                        {bootstrap.contactEmail}
                      </a>
                    </li>
                  ) : null}
                  {bootstrap.contactPhone ? (
                    <li className="flex items-center gap-2">
                      <Phone aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                      <a
                        href={`tel:${bootstrap.contactPhone}`}
                        className="hover:text-portal-text-primary"
                      >
                        {bootstrap.contactPhone}
                      </a>
                    </li>
                  ) : null}
                  {bootstrap.contactAddress ? (
                    <li className="flex items-center gap-2">
                      <MapPin aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                      <span>{bootstrap.contactAddress}</span>
                    </li>
                  ) : null}
                </ul>
              ) : null}
            </div>

            {/* 分组页脚导航列 */}
            <div className="grid grid-cols-2 gap-6 sm:grid-cols-3 md:col-span-7">
              {effectiveFooterNavs.map((group) => {
                const groupChildren = filterAndSortNavs(group.children);
                const resolvedGroup = resolveNavTarget(group, scope, defaultLocale);
                return (
                  <div key={group.id} className="space-y-2.5">
                    <p className="text-xs font-semibold text-portal-text-primary">{group.title}</p>
                    <ul className="space-y-2 text-xs text-portal-text-secondary">
                      {groupChildren.length > 0 ? (
                        groupChildren.map((child) => {
                          const resolved = resolveNavTarget(child, scope, defaultLocale);
                          if (!resolved) {
                            return null;
                          }
                          return (
                            <li key={child.id}>
                              {resolved.external ? (
                                <a
                                  href={resolved.href}
                                  target={resolved.openNewTab ? '_blank' : undefined}
                                  rel={resolved.openNewTab ? 'noopener noreferrer' : undefined}
                                  className="hover:text-portal-text-primary"
                                >
                                  {child.title}
                                </a>
                              ) : (
                                <Link to={resolved.href} className="hover:text-portal-text-primary">
                                  {child.title}
                                </Link>
                              )}
                            </li>
                          );
                        })
                      ) : resolvedGroup ? (
                        <li>
                          {resolvedGroup.external ? (
                            <a
                              href={resolvedGroup.href}
                              target={resolvedGroup.openNewTab ? '_blank' : undefined}
                              rel={resolvedGroup.openNewTab ? 'noopener noreferrer' : undefined}
                              className="hover:text-portal-text-primary"
                            >
                              {group.title}
                            </a>
                          ) : (
                            <Link to={resolvedGroup.href} className="hover:text-portal-text-primary">
                              {group.title}
                            </Link>
                          )}
                        </li>
                      ) : null}
                    </ul>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 版权与双备案合规栏（ICP + 公网安备） */}
          <div className="mt-8 flex flex-col gap-3 border-t border-portal-border-light pt-6 text-xs text-portal-text-muted sm:flex-row sm:items-center sm:justify-between">
            <span>{bootstrap.copyrightText || BRAND_CONFIG.footerText}</span>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              {bootstrap.icpNumber ? (
                <a
                  href={safeIcpHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-portal-text-primary"
                >
                  {bootstrap.icpNumber}
                </a>
              ) : null}
              {bootstrap.policeNumber ? (
                <a
                  href={safePoliceHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 hover:text-portal-text-primary"
                >
                  <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>{bootstrap.policeNumber}</span>
                </a>
              ) : null}
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
