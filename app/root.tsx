import { domAnimation, LazyMotion, MotionConfig } from 'motion/react';
import type { ReactNode } from 'react';
import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useMatches,
  useRouteLoaderData,
  type HeadersArgs,
} from 'react-router';
import { Toaster } from 'sonner';
import type { PortalBootstrapVO } from '~/api/types';
import { PortalErrorView } from '~/components/PortalErrorPages';
import { BRAND_CONFIG } from '~/config/brand';
import { cspNonceContext } from '~/lib/context.server';
import { sanitizeSafeUrl } from '~/lib/safe-hast';
import {
  buildRuntimeBrandStyle,
  buildThemeInitScript,
  colorModeToMetaContent,
  normalizePortalColorMode,
} from '~/lib/theme';
import type { Route } from './+types/root';
import './styles/index.css';

/**
 * 门户根文档布局壳（SSR 零 Cookie 防闪烁 + 运行态 HSL 动态主色 + 严格 CSP nonce + 克制动效根壳）：
 * 1. 首屏 <meta name="color-scheme"> 仅由当前站点 defaultColorMode 决定，绝不读取访客 Cookie；
 * 2. 紧随 <meta name="color-scheme"> 输出携带每请求 cspNonce 的极简防闪烁内联脚本（零 dangerouslySetInnerHTML）；
 * 3. 当命中有效站点时，将确定性 HSL 派生的 8 项品牌自定义属性注入 <html style>，中性 404/503 保持默认令牌零泄漏；
 * 4. 客户端挂载 MotionConfig(reducedMotion="user") + LazyMotion(domAnimation, strict) 与 sonner Toaster。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const THEME_INIT_SCRIPT = buildThemeInitScript();

interface MatchedBootstrapCarrier {
  readonly bootstrap?: PortalBootstrapVO;
}

export function headers({ errorHeaders, loaderHeaders }: HeadersArgs): Headers {
  if (errorHeaders && Array.from(errorHeaders.keys()).length > 0) {
    return errorHeaders;
  }
  return loaderHeaders;
}

export function loader({ context }: Route.LoaderArgs) {
  return {
    cspNonce: context.get(cspNonceContext),
  };
}

function useMatchedBootstrap(): PortalBootstrapVO | undefined {
  const matches = useMatches();
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const data = matches[index]?.loaderData as MatchedBootstrapCarrier | undefined;
    if (data?.bootstrap) {
      return data.bootstrap;
    }
  }
  return undefined;
}

export function Layout({ children }: { children: ReactNode }) {
  const data = useRouteLoaderData<typeof loader>('root');
  const bootstrap = useMatchedBootstrap();

  const cspNonce = data?.cspNonce || undefined;
  const htmlLang = bootstrap?.currentLocale || 'zh-CN';
  const defaultColorMode = normalizePortalColorMode(bootstrap?.defaultColorMode);
  const metaColorScheme = colorModeToMetaContent(defaultColorMode);
  const htmlDataTheme = defaultColorMode === 'system' ? undefined : defaultColorMode;
  const runtimeBrandStyle = buildRuntimeBrandStyle(bootstrap?.themePrimaryColor);
  const safeFaviconUrl =
    sanitizeSafeUrl(bootstrap?.faviconUrl, 'src') ?? sanitizeSafeUrl(BRAND_CONFIG.faviconSrc, 'src');

  return (
    // 防闪烁内联脚本会在水合前按 localStorage 同步改写 html[data-theme] 与 meta[name="color-scheme"]，
    // 按 React 官方约束仅在这两个叶子属性处声明 suppressHydrationWarning，避免影响其余子树校验。
    <html
      lang={htmlLang}
      data-theme={htmlDataTheme}
      style={runtimeBrandStyle}
      suppressHydrationWarning
    >
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content={metaColorScheme} suppressHydrationWarning />
        <script nonce={cspNonce}>{THEME_INIT_SCRIPT}</script>
        {safeFaviconUrl ? <link rel="icon" href={safeFaviconUrl} /> : null}
        <Meta />
        <Links />
      </head>
      <body>
        <div id="portal-app-root">
          <MotionConfig reducedMotion="user">
            <LazyMotion features={domAnimation} strict>
              {children}
            </LazyMotion>
          </MotionConfig>
          <Toaster position="top-center" richColors closeButton />
        </div>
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
  return <PortalErrorView error={error} />;
}
