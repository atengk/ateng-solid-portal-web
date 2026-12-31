import type { ReactNode } from 'react';
import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useRouteLoaderData,
} from 'react-router';
import type { Route } from './+types/root';
import { BRAND_CONFIG } from './config/brand';
import { cspNonceContext } from './lib/context.server';
import './styles/index.css';

/**
 * 门户根文档布局壳（最小 SSR 骨架）：
 * 透传每请求 cspNonce 至框架水合脚本，声明 Modern Web Guidance 规范的 <meta name="color-scheme">，
 * 全仓严格禁绝裸 HTML 注入。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export function loader({ context }: Route.LoaderArgs) {
  return {
    cspNonce: context.get(cspNonceContext),
    siteTitle: BRAND_CONFIG.siteTitle,
  };
}

export function Layout({ children }: { children: ReactNode }) {
  const data = useRouteLoaderData<typeof loader>('root');
  const cspNonce = data?.cspNonce || undefined;

  return (
    <html lang="zh-CN">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        <Meta />
        <Links />
      </head>
      <body>
        <div id="portal-app-root">{children}</div>
        <ScrollRestoration nonce={cspNonce} />
        <Scripts nonce={cspNonce} />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const status = isRouteErrorResponse(error) ? error.status : 500;
  const message = isRouteErrorResponse(error)
    ? error.statusText || '请求的页面暂不可用'
    : '服务暂时不可用，请稍后重试';

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col items-center justify-center px-6 py-16 text-center">
      <p className="font-mono text-sm font-semibold text-portal-primary">{status}</p>
      <h1 className="mt-3 text-2xl font-semibold text-portal-text-primary">{BRAND_CONFIG.shortName}</h1>
      <p className="mt-2 text-sm text-portal-text-secondary">{message}</p>
    </main>
  );
}
