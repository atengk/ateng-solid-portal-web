import { useMatches } from 'react-router';
import { BRAND_CONFIG } from '~/config/brand';
import { getBuiltinPortalMessages, translatePortal } from '~/lib/i18n';
import { portalHref } from '~/lib/route-scope';
import type { PortalLayoutLoaderData } from './portal-layout';

/**
 * 门户首页底盘视图（消费 portal-layout 实时 /portal/bootstrap 引导数据与 ext-i18n 合并 UI 词条）。
 *
 * @author Ateng
 * @since 2027-01-01
 */

function usePortalLayoutData(): PortalLayoutLoaderData | undefined {
  const matches = useMatches();
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const candidate = matches[index]?.loaderData as Partial<PortalLayoutLoaderData> | undefined;
    if (candidate?.bootstrap && candidate?.scope) {
      return candidate as PortalLayoutLoaderData;
    }
  }
  return undefined;
}

export default function HomeRoute() {
  const layoutData = usePortalLayoutData();
  const bootstrap = layoutData?.bootstrap;
  const scope = layoutData?.scope ?? { siteCode: null, locale: null };
  const messages = layoutData?.messages ?? getBuiltinPortalMessages(bootstrap?.currentLocale);

  const brandName = bootstrap?.siteName || BRAND_CONFIG.shortName;
  const tagline = bootstrap?.siteTagline || bootstrap?.slogan || BRAND_CONFIG.metaDescription;
  const footerText = bootstrap?.copyrightText || BRAND_CONFIG.footerText;
  const navHomeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const homeHref = portalHref(scope, '/', { defaultLocale: bootstrap?.defaultLocale });

  return (
    <div className="flex min-h-dvh flex-col bg-portal-bg text-portal-text-regular">
      <header className="border-b border-portal-border bg-portal-surface">
        <div className="mx-auto flex h-16 max-w-[var(--solid-portal-max-w)] items-center justify-between px-6">
          <a href={homeHref} className="flex items-center gap-3">
            <svg
              aria-hidden="true"
              className="h-7 w-7 text-portal-primary"
              viewBox="0 0 32 32"
              fill="none"
            >
              <path d="M11 5H24L21 10H8L11 5Z" fill="currentColor" />
              <path d="M9 13.5H26L23 18.5H6L9 13.5Z" fill="currentColor" fillOpacity="0.8" />
              <path d="M7 22H28L25 27H4L7 22Z" fill="currentColor" fillOpacity="0.62" />
            </svg>
            <span className="text-base font-semibold tracking-tight text-portal-text-primary">
              {brandName}
            </span>
          </a>

          <nav aria-label="主导航" className="flex items-center gap-5 text-sm">
            <a href={homeHref} className="font-medium text-portal-primary">
              {navHomeLabel}
            </a>
            {bootstrap?.headerNavs.map((nav) => (
              <a
                key={nav.id}
                href={portalHref(scope, nav.linkUrl || '/', {
                  defaultLocale: bootstrap.defaultLocale,
                })}
                className="text-portal-text-secondary transition-colors hover:text-portal-text-primary"
              >
                {nav.title}
              </a>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[var(--solid-portal-max-w)] flex-1 flex-col justify-center px-6 py-16">
        <section className="max-w-2xl space-y-4">
          <p className="font-mono text-xs uppercase tracking-wider text-portal-primary">
            {bootstrap?.siteCode ?? 'default'} · {bootstrap?.currentLocale ?? 'zh-CN'}
          </p>
          <h1 className="text-3xl font-semibold tracking-tight text-portal-text-primary sm:text-4xl">
            {brandName}
          </h1>
          <p className="text-base leading-7 text-portal-text-secondary">{tagline}</p>
        </section>
      </main>

      <footer className="border-t border-portal-border bg-portal-canvas">
        <div className="mx-auto flex max-w-[var(--solid-portal-max-w)] items-center justify-between px-6 py-6 text-xs text-portal-text-muted">
          <span>{footerText}</span>
          <span className="font-mono">
            {bootstrap?.icpNumber || 'React 19 · React Router v8 SSR'}
          </span>
        </div>
      </footer>
    </div>
  );
}
