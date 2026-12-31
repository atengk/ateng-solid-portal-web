import { BRAND_CONFIG } from '~/config/brand';
import type { Route } from './+types/home';

/**
 * 门户最小可运行 SSR 首页骨架：
 * 验真 React 19 + React Router v8 SSR 首屏直出、Tailwind v4 与 --solid-portal-* 浅深双态令牌链路。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export function meta(): Route.MetaDescriptors {
  return [
    { title: BRAND_CONFIG.siteTitle },
    { name: 'description', content: BRAND_CONFIG.metaDescription },
  ];
}

export function loader() {
  return {
    brandName: BRAND_CONFIG.shortName,
    description: BRAND_CONFIG.metaDescription,
    footerText: BRAND_CONFIG.footerText,
  };
}

export default function HomeRoute({ loaderData }: Route.ComponentProps) {
  return (
    <div className="flex min-h-dvh flex-col bg-portal-bg text-portal-text-regular">
      <header className="border-b border-portal-border bg-portal-surface">
        <div className="mx-auto flex h-16 max-w-[var(--solid-portal-max-w)] items-center justify-between px-6">
          <div className="flex items-center gap-3">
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
              {loaderData.brandName}
            </span>
          </div>
          <span className="rounded-md border border-portal-primary-border bg-portal-primary-soft px-2.5 py-1 font-mono text-xs font-medium text-portal-primary">
            SSR Chassis Ready
          </span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[var(--solid-portal-max-w)] flex-1 flex-col justify-center px-6 py-16">
        <section className="max-w-2xl space-y-4">
          <h1 className="text-3xl font-semibold tracking-tight text-portal-text-primary sm:text-4xl">
            {loaderData.brandName} 企业官网与内容门户
          </h1>
          <p className="text-base leading-7 text-portal-text-secondary">{loaderData.description}</p>
        </section>
      </main>

      <footer className="border-t border-portal-border bg-portal-canvas">
        <div className="mx-auto flex max-w-[var(--solid-portal-max-w)] items-center justify-between px-6 py-6 text-xs text-portal-text-muted">
          <span>{loaderData.footerText}</span>
          <span className="font-mono">React 19 · React Router v8 SSR</span>
        </div>
      </footer>
    </div>
  );
}
