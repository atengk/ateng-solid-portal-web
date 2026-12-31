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
  Phone,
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
 * 2. 吸顶导航栏：双态 Logo、两级导航与 @base-ui/react/menu 下拉、保留路径上下文的多语种切换器、
 *    三态主题切换器及基于 @base-ui/react/dialog 的无障碍移动导航抽屉；
 * 3. 双备案合规页脚骨架：站点简介、联系方式、分组页脚导航、版权声明以及 ICP / 公网安备合规外链。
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

function isNavActive(currentPathname: string, targetHref: string): boolean {
  const targetPath = targetHref.split('?')[0]?.split('#')[0] || '/';
  if (targetPath === '/') {
    return currentPathname === '/';
  }
  return currentPathname === targetPath || currentPathname.startsWith(`${targetPath}/`);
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

  const headerNavs = filterAndSortNavs(bootstrap.headerNavs);
  const footerNavs = filterAndSortNavs(bootstrap.footerNavs);

  const mainNavLabel = translatePortal(messages, 'portal.nav.mainLabel', '主导航');
  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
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
            {headerNavs.length === 0 ? (
              <Link
                to={homeHref}
                aria-current={isNavActive(location.pathname, homeHref) ? 'page' : undefined}
                className="rounded-md px-3 py-2 text-sm font-medium text-portal-primary"
              >
                {homeLabel}
              </Link>
            ) : (
              headerNavs.map((nav) => {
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
                const active = isNavActive(location.pathname, resolved.href);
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
              })
            )}
          </nav>

          {/* 右侧工具区：语种切换 + 三态主题切换 + 移动导航抽屉 */}
          <div className="flex items-center gap-2">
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
                    <nav aria-label={mainNavLabel} className="space-y-1">
                      {headerNavs.length === 0 ? (
                        <Link
                          to={homeHref}
                          onClick={() => setDrawerOpen(false)}
                          className="block rounded-md px-3 py-2 text-sm font-medium text-portal-primary"
                        >
                          {homeLabel}
                        </Link>
                      ) : (
                        headerNavs.map((nav) => {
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
                          return (
                            <Link
                              key={nav.id}
                              to={resolved.href}
                              onClick={() => setDrawerOpen(false)}
                              className="block rounded-md px-3 py-2 text-sm font-medium text-portal-text-regular hover:bg-portal-hover"
                            >
                              {nav.title}
                            </Link>
                          );
                        })
                      )}
                    </nav>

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
      <main className="mx-auto w-full max-w-[var(--solid-portal-max-w)] flex-1 px-4 py-8 sm:px-6 lg:py-12">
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
              {footerNavs.slice(0, 3).map((group) => {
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
