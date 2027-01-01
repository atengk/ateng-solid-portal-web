import http, { type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ServerBuild } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { EXT_PORTAL_ERROR_CODES } from '~/api/errors';
import type { PortalBootstrapVO } from '~/api/types';
import { BRAND_CONFIG } from '~/config/brand';
import * as entryServerModule from '~/entry.server';
import {
  buildRuntimeBrandStyle,
  buildThemeInitScript,
  computeContrastRatio,
  DARK_BG_HEX,
  DARK_SURFACE_HEX,
  deriveRuntimeBrandPalette,
  PORTAL_THEME_STORAGE_KEY,
} from '~/lib/theme';
import * as rootModule from '~/root';
import * as homeModule from '~/routes/home';
import * as notFoundModule from '~/routes/not-found';
import * as portalLayoutModule from '~/routes/portal-layout';
import { createPortalApp } from '../../server/app';
import { parseServerRuntimeConfig } from '../../server/env';
import { wrapRouteModule } from '../helpers/wrap-route-module';

/**
 * 接缝一（全错误码矩阵 + HSL 动态主色 + 零 SSR Cookie 污染）：
 * 在 Vitest Node 进程内装配真实 Express 5 与真实 React Router SSR 路由模块，
 * 仅以外缘 node:http 回环假上游模拟多租户与故障场景，端到端校验全部状态码、响应头与 HTML 内容。
 *
 * @author Ateng
 * @since 2027-01-01
 */

function makeBootstrap(overrides: Partial<PortalBootstrapVO> = {}): PortalBootstrapVO {
  return {
    siteId: '1001',
    siteCode: 'acme',
    primaryDomain: 'tenant-a.example.com',
    defaultLocale: 'zh-CN',
    currentLocale: 'zh-CN',
    enabledLocales: ['zh-CN', 'en-US'],
    siteName: '云升智造官网',
    siteTagline: '多租户企业级数字化云平台',
    slogan: null,
    seoTitleSuffix: '云升智造',
    seoDescription: '云升智造企业官网门户',
    seoKeywords: null,
    themePrimaryColor: '#7C3AED',
    defaultColorMode: 'light',
    logoUrl: null,
    darkLogoUrl: null,
    faviconUrl: null,
    icpNumber: '京ICP备20270001号-1',
    icpUrl: 'https://beian.miit.gov.cn/',
    policeNumber: '京公网安备11010502000001号',
    policeUrl: 'https://beian.mps.gov.cn/',
    contactEmail: 'contact@yunsheng.example.com',
    contactPhone: '400-800-2027',
    contactAddress: '北京市朝阳区',
    copyrightText: '© 2027 云升智造',
    footerSummary: null,
    socialLinks: [],
    headerNavs: [
      {
        id: '10',
        parentId: '0',
        position: 'HEADER',
        title: '产品与方案',
        linkType: 'INTERNAL',
        linkUrl: '/products',
        openNewTab: false,
        sort: 1,
        visible: true,
        children: [],
      },
    ],
    footerNavs: [],
    leadEnabled: true,
    leadCaptchaEnabled: true,
    siteVersion: 1,
    previewMode: false,
    ...overrides,
  };
}

/** 构造指向真实源码路由模块的 React Router ServerBuild，供进程内 Express 真 SSR 验收 */
function createRealPortalServerBuild(): ServerBuild {
  const scopeConfigs = [
    { id: 'scope-site-locale', path: 's/:siteCode/:locale', prefix: 'site-locale' },
    { id: 'scope-site', path: 's/:siteCode', prefix: 'site' },
    { id: 'scope-locale', path: ':locale', prefix: 'locale' },
    { id: 'scope-root', path: undefined, prefix: 'root' },
  ];

  const assetRoutes: Record<string, Record<string, unknown>> = {
    root: {
      id: 'root',
      path: '',
      module: '/assets/root.js',
      hasAction: false,
      hasLoader: true,
      hasClientAction: false,
      hasClientLoader: false,
      hasClientMiddleware: false,
      hasErrorBoundary: true,
      imports: [],
      css: [],
    },
  };

  const serverRoutes: Record<string, Record<string, unknown>> = {
    root: {
      id: 'root',
      path: '',
      module: wrapRouteModule(rootModule),
    },
  };

  for (const sc of scopeConfigs) {
    assetRoutes[sc.id] = {
      id: sc.id,
      parentId: 'root',
      path: sc.path,
      module: `/assets/${sc.id}.js`,
      hasAction: false,
      hasLoader: true,
      hasClientAction: false,
      hasClientLoader: false,
      hasClientMiddleware: false,
      hasErrorBoundary: true,
      imports: [],
      css: [],
    };
    serverRoutes[sc.id] = {
      id: sc.id,
      parentId: 'root',
      path: sc.path,
      module: wrapRouteModule(portalLayoutModule),
    };

    const homeId = `${sc.prefix}-home`;
    assetRoutes[homeId] = {
      id: homeId,
      parentId: sc.id,
      index: true,
      module: `/assets/${homeId}.js`,
      hasAction: false,
      hasLoader: true,
      hasClientAction: false,
      hasClientLoader: false,
      hasClientMiddleware: false,
      hasErrorBoundary: false,
      imports: [],
      css: [],
    };
    serverRoutes[homeId] = {
      id: homeId,
      parentId: sc.id,
      index: true,
      module: wrapRouteModule(homeModule),
    };

    const splatId = `${sc.prefix}-splat`;
    assetRoutes[splatId] = {
      id: splatId,
      parentId: sc.id,
      path: '*',
      module: `/assets/${splatId}.js`,
      hasAction: false,
      hasLoader: true,
      hasClientAction: false,
      hasClientLoader: false,
      hasClientMiddleware: false,
      hasErrorBoundary: false,
      imports: [],
      css: [],
    };
    serverRoutes[splatId] = {
      id: splatId,
      parentId: sc.id,
      path: '*',
      module: wrapRouteModule(notFoundModule),
    };
  }

  return {
    assets: {
      entry: { module: '/assets/entry.client.js', imports: [] },
      routes: assetRoutes,
      url: '/assets/manifest.js',
      version: 'test-t4',
    },
    assetsBuildDirectory: 'build/client',
    basename: '/',
    entry: {
      module: entryServerModule,
    },
    future: {
      unstable_optimizeDeps: false,
      unstable_subResourceIntegrity: false,
      v8_middleware: false,
      v8_splitRouteModules: false,
      v8_viteEnvironmentApi: false,
    },
    isSpaMode: false,
    publicPath: '/',
    routes: serverRoutes,
    ssr: true,
    routeDiscovery: { mode: 'lazy', manifestPath: '/__manifest' },
    allowedActionOrigins: false,
  } as unknown as ServerBuild;
}

describe('HSL 运行态动态主色派生与 WCAG 对比度守卫', () => {
  it('对任意合法 #RRGGBB 主色派生浅/深双态 8 项令牌，且深色主色暗底对比度恒 >= 4.5:1', () => {
    const sampleColors = [
      '#1D4ED8',
      '#000000',
      '#1E3A8A',
      '#7F1D1D',
      '#0F766E',
      '#7C3AED',
      '#D97706',
      '#FACC15',
      '#FFFFFF',
    ];

    for (const hex of sampleColors) {
      const palette = deriveRuntimeBrandPalette(hex);
      expect(palette).not.toBeNull();
      if (!palette) continue;

      expect(computeContrastRatio(palette.primaryDark, DARK_SURFACE_HEX)).toBeGreaterThanOrEqual(4.5);
      expect(computeContrastRatio(palette.primaryDark, DARK_BG_HEX)).toBeGreaterThanOrEqual(4.5);
      expect(palette.darkSurfaceContrast).toBeGreaterThanOrEqual(4.5);

      const styleVars = buildRuntimeBrandStyle(hex) as Record<string, string>;
      expect(styleVars['--solid-portal-primary-light']).toBe(palette.primaryLight);
      expect(styleVars['--solid-portal-primary-dark']).toBe(palette.primaryDark);
      expect(styleVars['--solid-portal-primary-hover-light']).toBe(palette.primaryHoverLight);
      expect(styleVars['--solid-portal-primary-hover-dark']).toBe(palette.primaryHoverDark);
      expect(styleVars['--solid-portal-primary-soft-light']).toBe(palette.primarySoftLight);
      expect(styleVars['--solid-portal-primary-soft-dark']).toBe(palette.primarySoftDark);
      expect(styleVars['--solid-portal-primary-border-light']).toBe(palette.primaryBorderLight);
      expect(styleVars['--solid-portal-primary-border-dark']).toBe(palette.primaryBorderDark);
    }
  });

  it('空值或非法主色返回 undefined 平滑回落默认 Cobalt 色板，防闪烁脚本零危险字符', () => {
    expect(buildRuntimeBrandStyle(null)).toBeUndefined();
    expect(buildRuntimeBrandStyle('')).toBeUndefined();
    expect(buildRuntimeBrandStyle('#123')).toBeUndefined();
    expect(buildRuntimeBrandStyle('#GGGGGG')).toBeUndefined();
    expect(buildRuntimeBrandStyle('red')).toBeUndefined();

    const script = buildThemeInitScript();
    expect(script).toContain(PORTAL_THEME_STORAGE_KEY);
    expect(script).not.toMatch(/[<>&]/);
  });
});

describe('进程内真实 Express + SSR 全错误码矩阵与零 Cookie 污染（接缝一）', () => {
  const servers: Server[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const srv = servers.pop();
      if (srv) {
        await new Promise<void>((resolve, reject) => {
          srv.close((err) => (err ? reject(err) : resolve()));
        });
      }
    }
  });

  async function startHttpServer(
    handler: (req: IncomingMessage, res: ServerResponse) => void,
  ): Promise<string> {
    return new Promise((resolve) => {
      const srv = http.createServer(handler);
      srv.listen(0, '127.0.0.1', () => {
        servers.push(srv);
        const addr = srv.address() as AddressInfo;
        resolve(`http://127.0.0.1:${addr.port}`);
      });
    });
  }

  async function startPortalSsrApp(apiUpstream: string): Promise<string> {
    const config = parseServerRuntimeConfig(['--production'], {
      API_UPSTREAM: apiUpstream,
      PORTAL_TRUST_PROXY: 'loopback',
      PORTAL_CACHE_TTL_MS: '0',
    });
    const app = createPortalApp({
      config,
      serverBuild: createRealPortalServerBuild(),
    });
    return new Promise((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => {
        servers.push(srv);
        const addr = srv.address() as AddressInfo;
        resolve(`http://127.0.0.1:${addr.port}`);
      });
    });
  }

  it('完整校验 200 公开/预览、131001/131003 中性 404、有效站 404、131018 403、131002 503 与扩展关闭 503', async () => {
    const upstreamUrl = await startHttpServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname === '/public/ext/i18n/bundle') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 404, msg: 'disabled', data: null }));
        return;
      }

      if (url.pathname === '/portal/home') {
        const portalHost = String(req.headers['x-portal-host'] ?? '');
        if (portalHost === 'unknown.example.com') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              code: EXT_PORTAL_ERROR_CODES.SITE_NOT_FOUND,
              msg: '站点不存在',
              data: null,
            }),
          );
          return;
        }
        if (portalHost === 'disabled.example.com') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              code: EXT_PORTAL_ERROR_CODES.TENANT_UNAVAILABLE,
              msg: '租户已停用',
              data: null,
            }),
          );
          return;
        }
        if (portalHost === 'maint.example.com') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              code: EXT_PORTAL_ERROR_CODES.SITE_MAINTENANCE,
              msg: '站点维护中',
              data: null,
            }),
          );
          return;
        }
        if (portalHost === 'ext-off.example.com') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ code: 404, msg: 'ext-portal disabled', data: null }));
          return;
        }
        const previewToken = url.searchParams.get('previewToken');
        res.writeHead(200, { 'Content-Type': 'application/json', ETag: '"tenant-a-home-v1"' });
        res.end(
          JSON.stringify({
            code: 200,
            msg: 'ok',
            data: {
              siteId: '1001',
              siteCode: 'acme',
              currentLocale: url.searchParams.get('locale') || 'zh-CN',
              siteVersion: 1,
              previewMode: previewToken === 'ptk_valid',
              blocks: [
                {
                  id: 'b-hero',
                  blockType: 'hero',
                  blockCode: 'home-hero',
                  status: 'PUBLISHED',
                  sort: 1,
                  localeCode: url.searchParams.get('locale') || 'zh-CN',
                  title: '云升智造官网',
                  subtitle: '多租户企业级数字化云平台',
                  config: {},
                  content: {
                    primaryCta: { label: '预约演示', href: '/contact' },
                  },
                  embeddedItems: [],
                },
              ],
            },
          }),
        );
        return;
      }

      if (url.pathname !== '/portal/bootstrap') {
        res.writeHead(404);
        res.end();
        return;
      }

      const portalHost = String(req.headers['x-portal-host'] ?? '');
      const previewToken = url.searchParams.get('previewToken');
      const reqLocale = url.searchParams.get('locale');

      // 131018 草稿预览令牌失效
      if (previewToken === 'ptk_expired') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            code: EXT_PORTAL_ERROR_CODES.PREVIEW_TOKEN_INVALID,
            msg: '预览令牌已失效',
            data: null,
          }),
        );
        return;
      }

      // 131001 未知域名
      if (portalHost === 'unknown.example.com') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            code: EXT_PORTAL_ERROR_CODES.SITE_NOT_FOUND,
            msg: '站点不存在',
            data: null,
          }),
        );
        return;
      }

      // 131003 停用租户
      if (portalHost === 'disabled.example.com') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            code: EXT_PORTAL_ERROR_CODES.TENANT_UNAVAILABLE,
            msg: '租户已停用',
            data: null,
          }),
        );
        return;
      }

      // 131002 站点维护中
      if (portalHost === 'maint.example.com') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            code: EXT_PORTAL_ERROR_CODES.SITE_MAINTENANCE,
            msg: '站点维护中',
            data: null,
          }),
        );
        return;
      }

      // ext-portal 关闭（后端 bootstrap 返 code: 404）
      if (portalHost === 'ext-off.example.com') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 404, msg: 'ext-portal disabled', data: null }));
        return;
      }

      // 平台默认租户 0（用于断言未知/停用域名绝不泄漏此品牌）
      if (portalHost === 'platform-root.example.com') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            code: 200,
            msg: 'ok',
            data: makeBootstrap({
              siteId: '0',
              siteCode: '000000',
              siteName: 'TenantZeroExclusiveBrand',
              icpNumber: '沪ICP备00000000号',
            }),
          }),
        );
        return;
      }

      // 正常租户 A（含自定义动态主色 #7C3AED 与 light 默认色彩模式）
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: '"tenant-a-v1"' });
      res.end(
        JSON.stringify({
          code: 200,
          msg: 'ok',
          data: makeBootstrap({
            currentLocale: reqLocale || 'zh-CN',
            previewMode: previewToken === 'ptk_valid',
          }),
        }),
      );
    });

    const portalUrl = await startPortalSsrApp(upstreamUrl);

    // 1. 200 公开页：Vary: Host、HSL <html style>、首页区块渲染与零 Cookie 污染
    const pubRes = await fetch(`${portalUrl}/`, {
      headers: { 'X-Forwarded-Host': 'tenant-a.example.com' },
    });
    const pubHtml = await pubRes.text();
    expect(pubRes.status).toBe(200);
    expect(pubRes.headers.get('cache-control')).toBe('public, s-maxage=60, stale-while-revalidate=300');
    expect(pubRes.headers.get('vary')).toContain('Host');
    expect(pubHtml).toContain('--solid-portal-primary-light:#7C3AED');
    expect(pubHtml).toContain('--solid-portal-primary-dark:');
    expect(pubHtml).toContain('<meta name="color-scheme" content="light"/>');
    expect(pubHtml).toContain('云升智造官网');
    expect(pubHtml).toContain('京ICP备20270001号-1');
    expect(pubHtml).toContain('data-portal-block="hero"');

    // 携带访客 Cookie 绝不改变 SSR 首屏 color-scheme
    const withCookieRes = await fetch(`${portalUrl}/`, {
      headers: {
        'X-Forwarded-Host': 'tenant-a.example.com',
        Cookie: `theme=dark; color-scheme=dark; ${PORTAL_THEME_STORAGE_KEY}=dark`,
      },
    });
    const withCookieHtml = await withCookieRes.text();
    expect(withCookieRes.status).toBe(200);
    expect(withCookieHtml).toContain('<meta name="color-scheme" content="light"/>');
    expect(withCookieHtml).toContain(`<link rel="icon" href="${BRAND_CONFIG.faviconSrc}"/>`);

    // 2. 200 有效预览态：private, no-store + noindex + 预览横幅
    const previewRes = await fetch(`${portalUrl}/?previewToken=ptk_valid`, {
      headers: { 'X-Forwarded-Host': 'tenant-a.example.com' },
    });
    const previewHtml = await previewRes.text();
    expect(previewRes.status).toBe(200);
    expect(previewRes.headers.get('cache-control')).toBe('private, no-store');
    expect(previewRes.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(previewHtml).toContain('data-portal-preview-banner="true"');

    // 3. 131001 未知域名：严格中性 404，严禁泄漏租户 0 与静态品牌/导航/备案
    const unknownRes = await fetch(`${portalUrl}/`, {
      headers: { 'X-Forwarded-Host': 'unknown.example.com' },
    });
    const unknownHtml = await unknownRes.text();
    expect(unknownRes.status).toBe(404);
    expect(unknownRes.headers.get('cache-control')).toBe('private, no-store');
    expect(unknownRes.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(unknownHtml).toContain('data-portal-error="neutral-404"');
    expect(unknownHtml).not.toContain('TenantZeroExclusiveBrand');
    expect(unknownHtml).not.toContain('云升智造官网');
    expect(unknownHtml).not.toContain(BRAND_CONFIG.shortName);
    expect(unknownHtml).not.toContain('沪ICP备00000000号');

    // 4. 131003 停用租户：同样严格中性 404 零泄漏
    const disabledRes = await fetch(`${portalUrl}/`, {
      headers: { 'X-Forwarded-Host': 'disabled.example.com' },
    });
    const disabledHtml = await disabledRes.text();
    expect(disabledRes.status).toBe(404);
    expect(disabledRes.headers.get('cache-control')).toBe('private, no-store');
    expect(disabledRes.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(disabledHtml).toContain('data-portal-error="neutral-404"');
    expect(disabledHtml).not.toContain('TenantZeroExclusiveBrand');
    expect(disabledHtml).not.toContain(BRAND_CONFIG.shortName);

    // 5. 有效站点下未知子路径（单段与多段）：404 + 套用站点 Runtime Site Brand 页壳
    const siteMissSingleRes = await fetch(`${portalUrl}/does-not-exist`, {
      headers: { 'X-Forwarded-Host': 'tenant-a.example.com' },
    });
    const siteMissSingleHtml = await siteMissSingleRes.text();
    expect(siteMissSingleRes.status).toBe(404);
    expect(siteMissSingleRes.headers.get('cache-control')).toBe('private, no-store');
    expect(siteMissSingleRes.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(siteMissSingleHtml).toContain('data-portal-error="site-404"');
    expect(siteMissSingleHtml).toContain('云升智造官网');

    const siteMissNestedRes = await fetch(`${portalUrl}/en-US/products/missing`, {
      headers: { 'X-Forwarded-Host': 'tenant-a.example.com' },
    });
    const siteMissNestedHtml = await siteMissNestedRes.text();
    expect(siteMissNestedRes.status).toBe(404);
    expect(siteMissNestedRes.headers.get('cache-control')).toBe('private, no-store');
    expect(siteMissNestedRes.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(siteMissNestedHtml).toContain('data-portal-error="site-404"');
    expect(siteMissNestedHtml).toContain('云升智造官网');

    // 6. 131018 预览令牌失效：403 + 一键移除 previewToken 链接
    const expiredRes = await fetch(`${portalUrl}/?previewToken=ptk_expired&from=admin`, {
      headers: { 'X-Forwarded-Host': 'tenant-a.example.com' },
    });
    const expiredHtml = await expiredRes.text();
    expect(expiredRes.status).toBe(403);
    expect(expiredRes.headers.get('cache-control')).toBe('private, no-store');
    expect(expiredRes.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(expiredHtml).toContain('data-portal-error="preview-403"');
    expect(expiredHtml).toContain('href="/?from=admin"');

    // 7. 131002 站点维护下线：503 + Retry-After: 300 + Static Fallback Brand
    const maintRes = await fetch(`${portalUrl}/`, {
      headers: { 'X-Forwarded-Host': 'maint.example.com' },
    });
    const maintHtml = await maintRes.text();
    expect(maintRes.status).toBe(503);
    expect(maintRes.headers.get('retry-after')).toBe('300');
    expect(maintRes.headers.get('cache-control')).toBe('private, no-store');
    expect(maintRes.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(maintHtml).toContain('data-portal-error="maintenance-503"');
    expect(maintHtml).toContain(BRAND_CONFIG.shortName);
    expect(maintHtml).toContain(`<link rel="icon" href="${BRAND_CONFIG.faviconSrc}"/>`);

    // 8. ext-portal 关闭（code: 404 on bootstrap）：503 + Retry-After: 60 + Static Fallback Brand
    const offRes = await fetch(`${portalUrl}/`, {
      headers: { 'X-Forwarded-Host': 'ext-off.example.com' },
    });
    const offHtml = await offRes.text();
    expect(offRes.status).toBe(503);
    expect(offRes.headers.get('retry-after')).toBe('60');
    expect(offRes.headers.get('cache-control')).toBe('private, no-store');
    expect(offRes.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(offHtml).toContain('data-portal-error="unavailable-503"');
    expect(offHtml).toContain(BRAND_CONFIG.shortName);
  });

  it('上游断连不可达时优雅降级 503 + Retry-After: 60 + Static Fallback Brand', async () => {
    const portalUrl = await startPortalSsrApp('http://127.0.0.1:1');
    const res = await fetch(`${portalUrl}/`, {
      headers: { 'X-Forwarded-Host': 'tenant-a.example.com' },
    });
    const html = await res.text();
    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('60');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(html).toContain('data-portal-error="unavailable-503"');
    expect(html).toContain(BRAND_CONFIG.shortName);
  });
});
