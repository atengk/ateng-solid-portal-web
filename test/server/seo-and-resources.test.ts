import http, { type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ServerBuild } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EXT_PORTAL_ERROR_CODES, PortalApiError } from '~/api/errors';
import {
  fetchPortalCaptcha,
  fetchPortalDownloadUrl,
  parseRetryAfterSeconds,
  submitPortalLead,
  triggerSafeBrowserDownload,
} from '~/api/proxy-client';
import type { PortalBootstrapVO, PortalSitemapDataVO } from '~/api/types';
import * as entryServerModule from '~/entry.server';
import {
  buildOrganizationJsonLd,
  buildPortalMeta,
  buildWebSiteJsonLd,
  PORTAL_SITEMAP_STATIC_PATHS,
  resolveCanonicalPublicOrigin,
} from '~/lib/seo';
import * as rootModule from '~/root';
import * as homeModule from '~/routes/home';
import * as notFoundModule from '~/routes/not-found';
import * as portalLayoutModule from '~/routes/portal-layout';
import * as robotsTxtModule from '~/routes/robots-txt';
import * as sitemapXmlModule from '~/routes/sitemap-xml';
import { createPortalApp } from '../../server/app';
import { parseServerRuntimeConfig } from '../../server/env';
import { wrapRouteModule } from '../helpers/wrap-route-module';

/**
 * 接缝一（零反射真 SEO 生成器、/sitemap.xml、/robots.txt 与浏览器同源代理客户端离线验证）：
 * 1. 通过进程内真实 Express 5 + React Router SSR 完整验证 /sitemap.xml（有权威主域输出 7 静态入口与精确多语条目、
 *    无权威主域返空 <urlset/> + private, no-store、404/503 错误映射）；
 * 2. 验证 /robots.txt（主域放行并输出 Sitemap:、未绑主域与副域名默认 Disallow: /、PORTAL_PUBLIC_ORIGIN 单站放行、404/503）；
 * 3. 验证 SSR HTML 原生 script:ld+json 将恶意 `</script><script>` 自动转义为 `\u003c`（零 dangerouslySetInnerHTML）；
 * 4. 验证 buildPortalMeta 标题后缀、OG/Twitter Card、无权威基址省略 Canonical 且零输出 127.0.0.1；
 * 5. 验证浏览器轻量代理客户端互斥 X-Portal-Site-Code、双形态 429 + Retry-After、40003、413 与安全下载校验。
 *
 * @author Ateng
 * @since 2027-01-01
 */

function makeBootstrap(overrides: Partial<PortalBootstrapVO> = {}): PortalBootstrapVO {
  return {
    siteId: '3001',
    siteCode: 'acme',
    primaryDomain: 'www.acme.example.com',
    defaultLocale: 'zh-CN',
    currentLocale: 'zh-CN',
    enabledLocales: ['zh-CN', 'en-US'],
    siteName: '云升智造',
    siteTagline: '多租户数字化门户平台',
    slogan: null,
    seoTitleSuffix: '企业官网',
    seoDescription: '云升智造企业官网与内容门户',
    seoKeywords: '工业云,数字门户',
    themePrimaryColor: '#0F766E',
    defaultColorMode: 'light',
    logoUrl: '/storage/local/logo.png',
    darkLogoUrl: null,
    faviconUrl: null,
    icpNumber: null,
    icpUrl: null,
    policeNumber: null,
    policeUrl: null,
    contactEmail: 'sales@acme.example.com',
    contactPhone: '400-888-2027',
    contactAddress: null,
    copyrightText: '© 2027 云升智造',
    footerSummary: null,
    socialLinks: [],
    headerNavs: [],
    footerNavs: [],
    leadEnabled: true,
    leadCaptchaEnabled: true,
    siteVersion: 1,
    previewMode: false,
    ...overrides,
  };
}

function makeSitemapData(overrides: Partial<PortalSitemapDataVO> = {}): PortalSitemapDataVO {
  return {
    primaryDomain: 'www.acme.example.com',
    defaultLocale: 'zh-CN',
    enabledLocales: ['zh-CN', 'en-US'],
    entries: [
      {
        entryType: 'PRODUCT',
        slug: 'cloud-os',
        availableLocales: ['zh-CN', 'en-US'],
        updateTime: '2027-01-01 08:30:00',
      },
      {
        entryType: 'CASE',
        slug: 'auto-factory',
        availableLocales: ['zh-CN'],
        updateTime: '2027-01-01T09:00:00Z',
      },
      {
        entryType: 'NOTICE',
        slug: 'spring-release',
        availableLocales: ['en-US'],
        updateTime: '2027-01-01',
      },
      {
        entryType: 'DOC',
        slug: 'quick-start',
        availableLocales: ['zh-CN', 'en-US'],
        updateTime: null,
      },
      {
        entryType: 'PAGE',
        slug: 'about',
        availableLocales: ['zh-CN'],
        updateTime: '2027-01-01 10:00:00',
      },
    ],
    ...overrides,
  };
}

/** 构造含顶层 /sitemap.xml 与 /robots.txt 资源路由的真实 ServerBuild */
function createSeoServerBuild(): ServerBuild {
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
    'portal-sitemap-xml': {
      id: 'portal-sitemap-xml',
      parentId: 'root',
      path: 'sitemap.xml',
      module: '/assets/sitemap-xml.js',
      hasAction: false,
      hasLoader: true,
      hasClientAction: false,
      hasClientLoader: false,
      hasClientMiddleware: false,
      hasErrorBoundary: false,
      imports: [],
      css: [],
    },
    'portal-robots-txt': {
      id: 'portal-robots-txt',
      parentId: 'root',
      path: 'robots.txt',
      module: '/assets/robots-txt.js',
      hasAction: false,
      hasLoader: true,
      hasClientAction: false,
      hasClientLoader: false,
      hasClientMiddleware: false,
      hasErrorBoundary: false,
      imports: [],
      css: [],
    },
  };

  const serverRoutes: Record<string, Record<string, unknown>> = {
    root: { id: 'root', path: '', module: wrapRouteModule(rootModule) },
    'portal-sitemap-xml': {
      id: 'portal-sitemap-xml',
      parentId: 'root',
      path: 'sitemap.xml',
      module: sitemapXmlModule,
    },
    'portal-robots-txt': {
      id: 'portal-robots-txt',
      parentId: 'root',
      path: 'robots.txt',
      module: robotsTxtModule,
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
    serverRoutes[homeId] = { id: homeId, parentId: sc.id, index: true, module: wrapRouteModule(homeModule) };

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
    serverRoutes[splatId] = { id: splatId, parentId: sc.id, path: '*', module: wrapRouteModule(notFoundModule) };
  }

  return {
    assets: {
      entry: { module: '/assets/entry.client.js', imports: [] },
      routes: assetRoutes,
      url: '/assets/manifest.js',
      version: 'test-seo-14c',
    },
    assetsBuildDirectory: 'build/client',
    basename: '/',
    entry: { module: entryServerModule },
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

describe('零反射 /sitemap.xml、/robots.txt 与 SSR JSON-LD 转义（接缝一）', () => {
  const servers: Server[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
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

  async function startSeoApp(
    apiUpstream: string,
    extraEnv: Record<string, string | undefined> = {},
  ): Promise<string> {
    const config = parseServerRuntimeConfig(['--production'], {
      API_UPSTREAM: apiUpstream,
      PORTAL_TRUST_PROXY: 'loopback',
      PORTAL_CACHE_TTL_MS: '0',
      ...extraEnv,
    });
    const app = createPortalApp({
      config,
      serverBuild: createSeoServerBuild(),
    });
    return new Promise((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => {
        servers.push(srv);
        const addr = srv.address() as AddressInfo;
        resolve(`http://127.0.0.1:${addr.port}`);
      });
    });
  }

  it('/sitemap.xml：权威主域输出 7 静态入口与精确多语条目，无主域返空 <urlset/> + private, no-store，故障返 404/503', async () => {
    const upstreamUrl = await startHttpServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const host = String(req.headers['x-portal-host'] ?? '');
      if (url.pathname !== '/portal/sitemap-data') {
        res.writeHead(404);
        res.end();
        return;
      }

      if (host === 'missing.example.com') {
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
      if (host === 'maint.example.com') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            code: EXT_PORTAL_ERROR_CODES.SITE_MAINTENANCE,
            msg: '维护中',
            data: null,
          }),
        );
        return;
      }
      if (host === 'unbound.example.com') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            code: 200,
            msg: 'ok',
            data: makeSitemapData({ primaryDomain: null }),
          }),
        );
        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: 200, msg: 'ok', data: makeSitemapData() }));
    });

    const portalUrl = await startSeoApp(upstreamUrl);

    // 1. 绑定权威主域：输出全部 7 个静态入口（含默认与次语种）及精确 availableLocales 条目
    const okRes = await fetch(`${portalUrl}/sitemap.xml`, {
      headers: { 'X-Forwarded-Host': 'www.acme.example.com' },
    });
    const xml = await okRes.text();
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('content-type')).toContain('application/xml');
    expect(okRes.headers.get('cache-control')).toContain('public, s-maxage=300');
    expect(okRes.headers.get('vary')).toContain('Host');
    expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
    expect(xml).not.toContain('127.0.0.1');

    for (const staticPath of PORTAL_SITEMAP_STATIC_PATHS) {
      const zhExpected =
        staticPath === '/'
          ? 'https://www.acme.example.com/'
          : `https://www.acme.example.com${staticPath}`;
      const enExpected =
        staticPath === '/'
          ? 'https://www.acme.example.com/en-US'
          : `https://www.acme.example.com/en-US${staticPath}`;
      expect(xml).toContain(`<loc>${zhExpected}</loc>`);
      expect(xml).toContain(`<loc>${enExpected}</loc>`);
    }

    // 校验业务条目精确 availableLocales（CASE 仅 zh-CN，NOTICE 仅 en-US 且共享 /news/:slug 规范路径）
    expect(xml).toContain('<loc>https://www.acme.example.com/products/cloud-os</loc>');
    expect(xml).toContain('<loc>https://www.acme.example.com/en-US/products/cloud-os</loc>');
    expect(xml).toContain('<loc>https://www.acme.example.com/cases/auto-factory</loc>');
    expect(xml).not.toContain('<loc>https://www.acme.example.com/en-US/cases/auto-factory</loc>');
    expect(xml).toContain('<loc>https://www.acme.example.com/en-US/news/spring-release</loc>');
    expect(xml).not.toContain('<loc>https://www.acme.example.com/news/spring-release</loc>');
    expect(xml).toContain('<loc>https://www.acme.example.com/docs/quick-start</loc>');
    expect(xml).toContain('<loc>https://www.acme.example.com/pages/about</loc>');
    expect(xml).toContain('hreflang="x-default"');

    // 2. 未绑主域且未配 PORTAL_PUBLIC_ORIGIN：返回空 <urlset/> + private, no-store 且零 127.0.0.1
    const unboundRes = await fetch(`${portalUrl}/sitemap.xml`, {
      headers: { 'X-Forwarded-Host': 'unbound.example.com' },
    });
    const unboundXml = await unboundRes.text();
    expect(unboundRes.status).toBe(200);
    expect(unboundRes.headers.get('cache-control')).toBe('private, no-store');
    expect(unboundXml).toContain('<urlset');
    expect(unboundXml).not.toContain('<url>');
    expect(unboundXml).not.toContain('127.0.0.1');
    expect(unboundXml).not.toContain('unbound.example.com');

    // 3. 站点不存在 -> 404；站点维护 -> 503 + Retry-After: 300
    const missingRes = await fetch(`${portalUrl}/sitemap.xml`, {
      headers: { 'X-Forwarded-Host': 'missing.example.com' },
    });
    expect(missingRes.status).toBe(404);

    const maintRes = await fetch(`${portalUrl}/sitemap.xml`, {
      headers: { 'X-Forwarded-Host': 'maint.example.com' },
    });
    expect(maintRes.status).toBe(503);
    expect(maintRes.headers.get('retry-after')).toBe('300');
  });

  it('/robots.txt：主域放行并输出 Sitemap:，未绑主域与副域名默认 Disallow: /，单站配置 PORTAL_PUBLIC_ORIGIN 放行，故障返 404/503', async () => {
    const upstreamUrl = await startHttpServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const host = String(req.headers['x-portal-host'] ?? '');
      if (url.pathname !== '/portal/bootstrap') {
        res.writeHead(404);
        res.end();
        return;
      }

      if (host === 'missing.example.com') {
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
      if (host === 'maint.example.com') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            code: EXT_PORTAL_ERROR_CODES.SITE_MAINTENANCE,
            msg: '维护中',
            data: null,
          }),
        );
        return;
      }
      if (host === 'unbound.example.com') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            code: 200,
            msg: 'ok',
            data: makeBootstrap({ primaryDomain: null }),
          }),
        );
        return;
      }

      // 主域名为 www.acme.example.com（alias.acme.example.com 属于副域名）
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          code: 200,
          msg: 'ok',
          data: makeBootstrap({ primaryDomain: 'www.acme.example.com' }),
        }),
      );
    });

    const portalUrl = await startSeoApp(upstreamUrl);

    // 1. 主域名命中：放行公开路径 + 禁止敏感/搜索前缀 + 声明 Sitemap
    const primaryRes = await fetch(`${portalUrl}/robots.txt`, {
      headers: { 'X-Forwarded-Host': 'www.acme.example.com' },
    });
    const primaryTxt = await primaryRes.text();
    expect(primaryRes.status).toBe(200);
    expect(primaryRes.headers.get('cache-control')).toContain('public, s-maxage=300');
    expect(primaryRes.headers.get('vary')).toContain('Host');
    expect(primaryTxt).toContain('Allow: /');
    for (const denied of ['/search', '/s/', '/portal/', '/public/', '/storage/', '/admin/', '/app/']) {
      expect(primaryTxt).toContain(`Disallow: ${denied}`);
    }
    expect(primaryTxt).toContain('Sitemap: https://www.acme.example.com/sitemap.xml');

    // 2. 副域名访问同一站点：默认输出 Disallow: / 且禁止公共缓存
    const aliasRes = await fetch(`${portalUrl}/robots.txt`, {
      headers: { 'X-Forwarded-Host': 'alias.acme.example.com' },
    });
    const aliasTxt = await aliasRes.text();
    expect(aliasRes.status).toBe(200);
    expect(aliasRes.headers.get('cache-control')).toBe('private, no-store');
    expect(aliasTxt).toBe('User-agent: *\nDisallow: /\n');

    // 3. 未绑主域且无 PORTAL_PUBLIC_ORIGIN：默认 Disallow: /
    const unboundRes = await fetch(`${portalUrl}/robots.txt`, {
      headers: { 'X-Forwarded-Host': 'unbound.example.com' },
    });
    expect(unboundRes.status).toBe(200);
    expect(await unboundRes.text()).toBe('User-agent: *\nDisallow: /\n');

    // 4. 单站模式显式配置 PORTAL_PUBLIC_ORIGIN 时允许抓取并输出受控基址 Sitemap
    const singleSitePortalUrl = await startSeoApp(upstreamUrl, {
      PORTAL_PUBLIC_ORIGIN: 'https://portal.single-site.example.com',
    });
    const singleRes = await fetch(`${singleSitePortalUrl}/robots.txt`, {
      headers: { 'X-Forwarded-Host': 'unbound.example.com' },
    });
    const singleTxt = await singleRes.text();
    expect(singleRes.status).toBe(200);
    expect(singleTxt).toContain('Allow: /');
    expect(singleTxt).toContain('Sitemap: https://portal.single-site.example.com/sitemap.xml');

    // 5. 站点不存在 -> 404；站点维护 -> 503
    const missingRes = await fetch(`${portalUrl}/robots.txt`, {
      headers: { 'X-Forwarded-Host': 'missing.example.com' },
    });
    expect(missingRes.status).toBe(404);

    const maintRes = await fetch(`${portalUrl}/robots.txt`, {
      headers: { 'X-Forwarded-Host': 'maint.example.com' },
    });
    expect(maintRes.status).toBe(503);
    expect(maintRes.headers.get('retry-after')).toBe('300');
  });

  it('SSR 渲染首页 <head> 时将恶意 `</script><script>` 经 React Router 原生 script:ld+json 转义为 \\u003c', async () => {
    const xssPayload = '云升</script><script>alert("xss")</script>智造';
    const upstreamUrl = await startHttpServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname === '/public/ext/i18n/bundle') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 404, msg: 'disabled', data: null }));
        return;
      }
      if (url.pathname === '/portal/bootstrap') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            code: 200,
            msg: 'ok',
            data: makeBootstrap({
              siteName: xssPayload,
              primaryDomain: 'www.acme.example.com',
            }),
          }),
        );
        return;
      }
      if (url.pathname === '/portal/home') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            code: 200,
            msg: 'ok',
            data: {
              siteId: '3001',
              siteCode: 'acme',
              currentLocale: 'zh-CN',
              siteVersion: 1,
              previewMode: false,
              blocks: [],
            },
          }),
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });

    const portalUrl = await startSeoApp(upstreamUrl);
    const res = await fetch(`${portalUrl}/`, {
      headers: { 'X-Forwarded-Host': 'www.acme.example.com' },
    });
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(html).toContain('type="application/ld+json"');
    expect(html).toContain('\\u003c/script\\u003e\\u003cscript\\u003ealert(');
    expect(html).not.toContain('</script><script>alert("xss")</script>');
    expect(html).toContain('rel="canonical" href="https://www.acme.example.com/"');
    expect(html).toContain('hrefLang="en-US" href="https://www.acme.example.com/en-US"');
  });
});

describe('统一 SEO 生成器（buildPortalMeta）与权威基址收敛单元测试', () => {
  it('权威公网基址拒止回环地址并严格按 primaryDomain -> PORTAL_PUBLIC_ORIGIN 收敛', () => {
    expect(resolveCanonicalPublicOrigin('WWW.Acme.Example.com:443.', 'https://fallback.test')).toBe(
      'https://www.acme.example.com',
    );
    expect(resolveCanonicalPublicOrigin(null, 'https://portal.example.com/')).toBe(
      'https://portal.example.com',
    );
    expect(resolveCanonicalPublicOrigin('127.0.0.1', 'http://localhost:28004')).toBeNull();
    expect(resolveCanonicalPublicOrigin(null, 'http://127.0.0.1:28004')).toBeNull();
  });

  it('校验标题后缀、OG/Twitter Card、无权威基址省略 Canonical 且零输出 127.0.0.1，/s/:siteCode 与 /search 强制 noindex', () => {
    const bootstrap = makeBootstrap({ primaryDomain: null });

    // 1. 无权威基址：输出 title 后缀与 OG/Twitter，省略 canonical/hreflang 且严禁出现 127.0.0.1
    const noOriginMeta = buildPortalMeta({
      bootstrap,
      scope: { siteCode: null, locale: null },
      canonicalOrigin: null,
      innerPath: '/products/cloud',
      pageTitle: '工业云平台',
      description: '全栈工业云方案',
      ogType: 'article',
      jsonLd: [
        buildOrganizationJsonLd({ bootstrap, canonicalOrigin: null }),
        buildWebSiteJsonLd({ bootstrap, canonicalOrigin: null }),
      ],
    });
    const serialized = JSON.stringify(noOriginMeta);
    expect(noOriginMeta).toContainEqual({ title: '工业云平台 - 企业官网' });
    expect(noOriginMeta).toContainEqual({ property: 'og:type', content: 'article' });
    expect(noOriginMeta).toContainEqual({ name: 'twitter:title', content: '工业云平台 - 企业官网' });
    expect(noOriginMeta.some((m) => 'rel' in m && m.rel === 'canonical')).toBe(false);
    expect(serialized).not.toContain('127.0.0.1');

    // 2. /s/:siteCode 与 /search：即使存在权威基址也必须强制 noindex, nofollow 并省略 Canonical
    const siteScopeMeta = buildPortalMeta({
      bootstrap: makeBootstrap({ primaryDomain: 'www.acme.example.com' }),
      scope: { siteCode: 'acme', locale: null },
      canonicalOrigin: 'https://www.acme.example.com',
      innerPath: '/products',
      pageTitle: '产品中心',
    });
    expect(siteScopeMeta).toContainEqual({ name: 'robots', content: 'noindex, nofollow' });
    expect(siteScopeMeta.some((m) => 'rel' in m && m.rel === 'canonical')).toBe(false);

    const searchMeta = buildPortalMeta({
      bootstrap: makeBootstrap({ primaryDomain: 'www.acme.example.com' }),
      scope: { siteCode: null, locale: null },
      canonicalOrigin: 'https://www.acme.example.com',
      innerPath: '/search',
      pageTitle: '站内搜索',
    });
    expect(searchMeta).toContainEqual({ name: 'robots', content: 'noindex, nofollow' });
    expect(searchMeta.some((m) => 'rel' in m && m.rel === 'canonical')).toBe(false);
  });
});

describe('浏览器轻量同源代理客户端（app/api/proxy-client.ts）', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('在 /s/:siteCode 作用域注入互斥 X-Portal-Site-Code（不发 X-Portal-Host），完整处理双形态 429/Retry-After、40003 与 413', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');

    // 1. 成功拉取验证码并验证请求头互斥
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 200,
          msg: 'ok',
          data: { captchaKey: 'k1', imageBase64: 'data:image/png;base64,AAA', expireSeconds: 120 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const captcha = await fetchPortalCaptcha({ siteCode: 'Acme', locale: 'zh-CN' });
    expect(captcha.captchaKey).toBe('k1');
    const firstCallHeaders = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
    expect(firstCallHeaders.get('x-portal-site-code')).toBe('acme');
    expect(firstCallHeaders.get('x-portal-host')).toBeNull();
    expect(firstCallHeaders.get('x-locale')).toBe('zh-CN');

    // 2. 网关层 HTTP 429 + Retry-After 秒数解析
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 429, msg: '网关限流' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'Retry-After': '45' },
      }),
    );
    await expect(
      submitPortalLead({ contactName: '张三', companyName: '云升', phone: '13800138000' }),
    ).rejects.toMatchObject({
      name: 'PortalApiError',
      httpStatus: 429,
      retryAfterSeconds: 45,
    });

    // 3. 应用层 HTTP 200 + Result.code=131015（限流）与 40003（@Idempotent 防重）
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 131015, msg: '操作频繁' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Retry-After': '30' },
      }),
    );
    await expect(
      submitPortalLead({ contactName: '张三', companyName: '云升', phone: '13800138000' }),
    ).rejects.toMatchObject({
      code: 131015,
      httpStatus: 429,
      retryAfterSeconds: 30,
    });

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 40003, msg: '请勿重复提交' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    await expect(
      submitPortalLead({ contactName: '张三', companyName: '云升', phone: '13800138000' }),
    ).rejects.toMatchObject({
      code: 40003,
      httpStatus: 409,
    });

    // 4. 代理层 413 请求体超 64KB
    fetchMock.mockResolvedValueOnce(new Response('Payload Too Large', { status: 413 }));
    await expect(
      submitPortalLead({ contactName: '张三', companyName: '云升', phone: '13800138000' }),
    ).rejects.toBeInstanceOf(PortalApiError);

    // 5. 下载签链成功解包
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 200,
          msg: 'ok',
          data: {
            id: '9001',
            url: '/storage/local/download?token=t1',
            fileName: 'guide.pdf',
            fileExt: 'pdf',
            fileSize: 1024,
            downloadCount: 8,
            presigned: false,
            expiresInSeconds: 300,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const dl = await fetchPortalDownloadUrl('9001', { siteCode: 'acme' });
    expect(dl.url).toBe('/storage/local/download?token=t1');

    // 6. Retry-After 解析（纯秒数与 HTTP-date）及下载器安全协议拦截（无 DOM 环境下拒止非法协议）
    expect(parseRetryAfterSeconds('120')).toBe(120);
    expect(parseRetryAfterSeconds('Wed, 21 Oct 2027 07:28:30 GMT', Date.parse('Wed, 21 Oct 2027 07:28:00 GMT'))).toBe(30);
    expect(triggerSafeBrowserDownload('javascript:alert(1)', 'bad.pdf')).toBe(false);
    expect(triggerSafeBrowserDownload('//evil.example.com/file.pdf', 'bad.pdf')).toBe(false);
  });
});
