import http, { type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ServerBuild } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { EXT_PORTAL_ERROR_CODES } from '~/api/errors';
import type { PortalBootstrapVO, PortalHomeBlockVO, PortalHomeVO } from '~/api/types';
import { BRAND_CONFIG } from '~/config/brand';
import * as entryServerModule from '~/entry.server';
import * as rootModule from '~/root';
import * as homeModule from '~/routes/home';
import * as notFoundModule from '~/routes/not-found';
import * as portalLayoutModule from '~/routes/portal-layout';
import { createPortalApp } from '../../server/app';
import { parseServerRuntimeConfig } from '../../server/env';
import { wrapRouteModule } from '../helpers/wrap-route-module';

/**
 * 接缝一（真实 Express 5 + React Router SSR 正式首页全 10 类受控结构化区块与真 SEO 验收）：
 * 1. 验证全部 10 类受控区块 HTML 渲染、未知 blockType 静默忽略、空区块渲染站点欢迎引导卡；
 * 2. 验证首屏 hero 静态直出不含 `opacity:0`/`opacity: 0` 阻塞样式，无配图 hero 不含硬编码框架私货，
 *    有配图 hero 输出 `loading="eager"` 与 `fetchpriority="high"`；
 * 3. 验证有效 `HOME` 预览令牌展示草稿区块并输出 `private, no-store` + `noindex`，失效令牌返回 403；
 * 4. 验证首页 `<head>` 输出 `Organization`、`WebSite`（含当前语种 `SearchAction`）与 `FAQPage` JSON-LD，
 *    恶意 `</script><script>` 载荷安全逃逸为 `\u003c`；
 * 5. 验证 4 态 `Route Scope`（`/en-US`、`/s/:siteCode`）下全部区块站内链接正确继承作用域前缀。
 *
 * @author Ateng
 * @since 2027-01-01
 */

function makeBootstrap(overrides: Partial<PortalBootstrapVO> = {}): PortalBootstrapVO {
  return {
    siteId: '4001',
    siteCode: 'yunsheng',
    primaryDomain: 'www.yunsheng.example.com',
    defaultLocale: 'zh-CN',
    currentLocale: 'zh-CN',
    enabledLocales: ['zh-CN', 'en-US'],
    siteName: '云杉制造云',
    siteTagline: '面向离散制造的数字孪生与协同平台',
    slogan: null,
    seoTitleSuffix: '云杉制造云',
    seoDescription: '云杉制造云企业官网',
    seoKeywords: '工业云,智能制造',
    themePrimaryColor: '#0F766E',
    defaultColorMode: 'light',
    logoUrl: '/storage/local/logo.png',
    darkLogoUrl: null,
    faviconUrl: null,
    icpNumber: '苏ICP备20270001号',
    icpUrl: 'https://beian.miit.gov.cn/',
    policeNumber: null,
    policeUrl: null,
    contactEmail: 'biz@yunsheng.example.com',
    contactPhone: '400-910-1001',
    contactAddress: null,
    copyrightText: '© 2027 云杉制造云',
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

function makeAllTenBlocks(options: {
  readonly withHeroImage?: boolean;
  readonly faqXss?: boolean;
  readonly includeDraftBlock?: boolean;
} = {}): PortalHomeBlockVO[] {
  const blocks: PortalHomeBlockVO[] = [
    {
      id: 'b-1',
      blockType: 'hero',
      blockCode: 'home-hero',
      status: 'PUBLISHED',
      sort: 10,
      localeCode: 'zh-CN',
      title: '产线质量与备件协同平台',
      subtitle: '实时洞察每一台核心设备的运行状态与良率波动',
      config: options.withHeroImage
        ? { backgroundImageUrl: '/storage/local/hero-plant.webp' }
        : {},
      content: {
        announcement: {
          badge: '新版本',
          text: '工业边缘采集 4.0 正式发布',
          href: '/news/edge-v4',
        },
        primaryCta: { label: '预约方案演示', href: '/contact' },
        secondaryCta: { label: '浏览帮助文档', href: '/docs' },
      },
      embeddedItems: [],
    },
    {
      id: 'b-2',
      blockType: 'stats',
      blockCode: 'home-stats',
      status: 'PUBLISHED',
      sort: 20,
      localeCode: 'zh-CN',
      title: null,
      subtitle: null,
      config: { columns: 4 },
      content: {
        items: [
          { label: '数字化工厂', value: '186', suffix: '+', description: '覆盖汽车与装备制造' },
          { label: '在线可用率', value: '99.98', suffix: '%' },
        ],
      },
      embeddedItems: [],
    },
    {
      id: 'b-3',
      blockType: 'features',
      blockCode: 'home-features',
      status: 'PUBLISHED',
      sort: 30,
      localeCode: 'zh-CN',
      title: '核心工程能力',
      subtitle: '稳定、低延迟的工业协同底座',
      config: { columns: 3 },
      content: {
        items: [
          { title: '安全采集', description: '边缘网关零丢包接入', icon: 'lucide:shield-check', href: '/products' },
          { title: '未知图标回退', description: '自动回落默认图标', icon: 'non-existent-icon' },
        ],
      },
      embeddedItems: [],
    },
    {
      id: 'b-4',
      blockType: 'products_showcase',
      blockCode: 'home-products',
      status: 'PUBLISHED',
      sort: 40,
      localeCode: 'zh-CN',
      title: '核心产品矩阵',
      subtitle: '按需组合',
      config: { mode: 'AUTO', limit: 3 },
      content: {
        moreCta: { label: '全部产品', href: '/products' },
      },
      embeddedItems: [
        {
          id: 'p-1',
          entryType: 'PRODUCT',
          categoryId: '1',
          categoryCode: 'mes',
          categoryName: '生产制造',
          slug: 'smart-mes',
          localeCode: 'zh-CN',
          title: '云杉 MES 执行系统',
          summary: '覆盖排程、工单、质检与追溯全流程',
          coverUrl: null,
          isPinned: 1,
          isFeatured: 1,
          sort: 1,
          viewCount: 120,
          publishTime: '2027-01-01 08:00:00',
          updateTime: null,
          extra: null,
          extraI18n: { specs: [{ label: '部署方式', value: '私有云 / 混合云' }] },
        },
      ],
    },
    {
      id: 'b-5',
      blockType: 'cases_showcase',
      blockCode: 'home-cases',
      status: 'PUBLISHED',
      sort: 50,
      localeCode: 'zh-CN',
      title: '客户标杆案例',
      subtitle: null,
      config: { mode: 'AUTO', limit: 3 },
      content: {},
      embeddedItems: [
        {
          id: 'c-1',
          entryType: 'CASE',
          categoryId: '2',
          categoryCode: 'auto',
          categoryName: '汽车零部件',
          slug: 'huadong-plant',
          localeCode: 'zh-CN',
          title: '华东精密集团 12 座工厂统一追溯',
          summary: '质检响应效率显著提升',
          coverUrl: null,
          isPinned: 0,
          isFeatured: 1,
          sort: 1,
          viewCount: 88,
          publishTime: '2027-01-01 09:00:00',
          updateTime: null,
          extra: null,
          extraI18n: {
            clientName: '华东精密集团',
            industry: '精密制造',
            metrics: [{ label: '响应提速', value: '42%' }],
          },
        },
      ],
    },
    {
      id: 'b-6',
      blockType: 'logo_wall',
      blockCode: 'home-logos',
      status: 'PUBLISHED',
      sort: 60,
      localeCode: 'zh-CN',
      title: '信赖我们的行业客户',
      subtitle: null,
      config: {},
      content: {
        items: [
          { name: '华东精密', logoUrl: '/storage/local/logo-hd.png', url: 'https://partner.example.com' },
          { name: '星河装备' },
        ],
      },
      embeddedItems: [],
    },
    {
      id: 'b-7',
      blockType: 'testimonials',
      blockCode: 'home-testimonials',
      status: 'PUBLISHED',
      sort: 70,
      localeCode: 'zh-CN',
      title: '客户声音',
      subtitle: null,
      config: {},
      content: {
        items: [
          {
            quote: '产线追溯上线三个月内将客诉定位时间从两天缩短到十分钟。',
            author: '周明远',
            role: '数字化总监',
            company: '华东精密集团',
          },
        ],
      },
      embeddedItems: [],
    },
    {
      id: 'b-8',
      blockType: 'news_showcase',
      blockCode: 'home-news',
      status: 'PUBLISHED',
      sort: 80,
      localeCode: 'zh-CN',
      title: '新闻与公告',
      subtitle: null,
      config: { mode: 'AUTO', limit: 4 },
      content: {},
      embeddedItems: [
        {
          id: 'n-1',
          entryType: 'NOTICE',
          categoryId: null,
          categoryCode: null,
          categoryName: null,
          slug: 'edge-v4',
          localeCode: 'zh-CN',
          title: '边缘采集网关 v4.0 正式发布公告',
          summary: '支持 OPC-UA 与 Modbus 毫秒级订阅',
          coverUrl: null,
          isPinned: 1,
          isFeatured: 0,
          sort: 1,
          viewCount: 300,
          publishTime: '2027-01-01 10:00:00',
          updateTime: null,
          extra: null,
          extraI18n: null,
        },
      ],
    },
    {
      id: 'b-9',
      blockType: 'faq',
      blockCode: 'home-faq',
      status: 'PUBLISHED',
      sort: 90,
      localeCode: 'zh-CN',
      title: '常见问题',
      subtitle: null,
      config: {},
      content: {
        items: [
          {
            question: options.faqXss
              ? '如何防注入</script><script>alert("faq")</script>风险？'
              : '是否支持私有化离线部署？',
            answer: '完整支持内网私有云与离线镜像部署。',
          },
          {
            question: '多厂区数据如何隔离？',
            answer: '按租户主键与独立域名实现端到端数据隔离。',
          },
        ],
      },
      embeddedItems: [],
    },
    {
      id: 'b-10',
      blockType: 'cta_banner',
      blockCode: 'home-cta',
      status: 'PUBLISHED',
      sort: 100,
      localeCode: 'zh-CN',
      title: '开启数字化产线升级',
      subtitle: '预约行业解决方案架构师一对一演示',
      config: {},
      content: {
        primaryCta: { label: '立即联系咨询', href: '/contact' },
        secondaryCta: { label: '下载产品白皮书', href: '/downloads' },
      },
      embeddedItems: [],
    },
    // 未收录的未知 blockType，前端必须静默忽略且绝不崩页
    {
      id: 'b-unknown',
      blockType: 'future_experimental_canvas',
      blockCode: 'unknown-block',
      status: 'PUBLISHED',
      sort: 110,
      localeCode: 'zh-CN',
      title: 'ShouldNotRenderUnknownBlock',
      subtitle: null,
      config: {},
      content: {},
      embeddedItems: [],
    },
  ];

  if (options.includeDraftBlock) {
    blocks.push({
      id: 'b-draft',
      blockType: 'cta_banner',
      blockCode: 'draft-promo-banner',
      status: 'DRAFT',
      sort: 105,
      localeCode: 'zh-CN',
      title: '草稿态专属预览横幅',
      subtitle: '仅在携带有效 HOME 预览令牌时可见',
      config: {},
      content: {
        primaryCta: { label: '草稿预览入口', href: '/contact' },
      },
      embeddedItems: [],
    });
  }

  return blocks;
}

function createHomeServerBuild(): ServerBuild {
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
    root: { id: 'root', path: '', module: wrapRouteModule(rootModule) },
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
      version: 'test-home-blocks-14c',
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

describe('正式官网首页 10 类受控区块、预览闭环与 FAQPage 真 SEO（接缝一）', () => {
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

  async function startHomeSsrApp(apiUpstream: string): Promise<string> {
    const config = parseServerRuntimeConfig(['--production'], {
      API_UPSTREAM: apiUpstream,
      PORTAL_TRUST_PROXY: 'loopback',
      PORTAL_CACHE_TTL_MS: '0',
    });
    const app = createPortalApp({
      config,
      serverBuild: createHomeServerBuild(),
    });
    return new Promise((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => {
        servers.push(srv);
        const addr = srv.address() as AddressInfo;
        resolve(`http://127.0.0.1:${addr.port}`);
      });
    });
  }

  it('完整渲染 10 类受控区块、静默忽略未知类型、首屏 hero 零 opacity:0 且无框架私货，同步输出转义后 Organization/WebSite/FAQPage JSON-LD', async () => {
    const upstreamUrl = await startHttpServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const locale = url.searchParams.get('locale') || 'zh-CN';
      const previewToken = url.searchParams.get('previewToken');
      const host = String(req.headers['x-portal-host'] ?? '');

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
              currentLocale: locale,
              previewMode: previewToken === 'ptk_home_ok',
            }),
          }),
        );
        return;
      }

      if (url.pathname === '/portal/home') {
        if (previewToken === 'ptk_home_expired') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              code: EXT_PORTAL_ERROR_CODES.PREVIEW_TOKEN_INVALID,
              msg: '首页预览令牌已过期',
              data: null,
            }),
          );
          return;
        }

        const isEmptySite = host === 'empty.example.com';
        const withImage = host === 'hero-img.example.com';
        const homePayload: PortalHomeVO = {
          siteId: '4001',
          siteCode: 'yunsheng',
          currentLocale: locale,
          siteVersion: 1,
          previewMode: previewToken === 'ptk_home_ok',
          blocks: isEmptySite
            ? []
            : makeAllTenBlocks({
                withHeroImage: withImage,
                faqXss: true,
                includeDraftBlock: previewToken === 'ptk_home_ok',
              }),
        };
        res.writeHead(200, { 'Content-Type': 'application/json', ETag: '"home-v1"' });
        res.end(JSON.stringify({ code: 200, msg: 'ok', data: homePayload }));
        return;
      }

      res.writeHead(404);
      res.end();
    });

    const portalUrl = await startHomeSsrApp(upstreamUrl);

    // 1. 公开首页全 10 类区块 + FAQPage 转义 JSON-LD + 零 opacity:0 + 零框架私货
    const res = await fetch(`${portalUrl}/`, {
      headers: { 'X-Forwarded-Host': 'www.yunsheng.example.com' },
    });
    const html = await res.text();

    expect(res.status).toBe(200);
    for (const blockType of [
      'hero',
      'stats',
      'features',
      'products_showcase',
      'cases_showcase',
      'logo_wall',
      'testimonials',
      'news_showcase',
      'faq',
      'cta_banner',
    ]) {
      expect(html).toContain(`data-portal-block="${blockType}"`);
    }

    // 未知 blockType 必须静默忽略（仅校验已渲染的 DOM 主体区域，避免误命中 React Router 流式序列化的 loaderData JSON）
    const mainMatch = html.match(/<main[\s\S]*?<\/main>/);
    expect(mainMatch).not.toBeNull();
    const renderedMainHtml = mainMatch?.[0] ?? '';
    expect(renderedMainHtml).not.toContain('ShouldNotRenderUnknownBlock');
    expect(renderedMainHtml).not.toContain('future_experimental_canvas');

    // 首屏 Hero 无 opacity: 0 阻塞且无配图态零框架硬编码架构文案
    expect(html).not.toMatch(/opacity:\s*0(?:\D|$)/);
    expect(html).not.toContain(BRAND_CONFIG.shortName);
    expect(html).not.toContain('同源双装配');
    expect(html).toContain('portal-hero-grid-bg');

    // Head 输出 Organization、WebSite(SearchAction) 与转义后的 FAQPage JSON-LD
    expect(html).toContain('"@type":"Organization"');
    expect(html).toContain('"@type":"WebSite"');
    expect(html).toContain('"@type":"SearchAction"');
    expect(html).toContain('https://www.yunsheng.example.com/search?q={search_term_string}');
    expect(html).toContain('"@type":"FAQPage"');
    expect(html).toContain('\\u003c/script\\u003e\\u003cscript\\u003ealert(');
    expect(html).not.toContain('</script><script>alert("faq")</script>');

    // 2. 有配图 Hero 双栏模式：主图必须携带 loading="eager" 与 fetchpriority="high"
    const imgRes = await fetch(`${portalUrl}/`, {
      headers: { 'X-Forwarded-Host': 'hero-img.example.com' },
    });
    const imgHtml = await imgRes.text();
    expect(imgRes.status).toBe(200);
    expect(imgHtml).toContain('src="/storage/local/hero-plant.webp"');
    expect(imgHtml).toContain('loading="eager"');
    expect(imgHtml).toMatch(/fetchpriority="high"/i);

    // 3. 有效 HOME 草稿预览令牌：展示草稿态区块且强制 private, no-store + noindex
    const previewRes = await fetch(`${portalUrl}/?previewToken=ptk_home_ok`, {
      headers: { 'X-Forwarded-Host': 'www.yunsheng.example.com' },
    });
    const previewHtml = await previewRes.text();
    expect(previewRes.status).toBe(200);
    expect(previewRes.headers.get('cache-control')).toBe('private, no-store');
    expect(previewRes.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(previewHtml).toContain('草稿态专属预览横幅');

    // 4. 失效 HOME 预览令牌：精准返回 403 预览失效页
    const expiredRes = await fetch(`${portalUrl}/?previewToken=ptk_home_expired`, {
      headers: { 'X-Forwarded-Host': 'www.yunsheng.example.com' },
    });
    expect(expiredRes.status).toBe(403);
    expect(await expiredRes.text()).toContain('data-portal-error="preview-403"');

    // 5. 无已发布区块站点：呈现运行态站点欢迎空态引导卡
    const emptyRes = await fetch(`${portalUrl}/`, {
      headers: { 'X-Forwarded-Host': 'empty.example.com' },
    });
    const emptyHtml = await emptyRes.text();
    expect(emptyRes.status).toBe(200);
    expect(emptyHtml).toContain('data-portal-home-empty="true"');
    expect(emptyHtml).toContain('云杉制造云');

    // 6. 次语种 /en-US 与兜底 /s/:siteCode 作用域下，所有区块站内链接均自动继承对应前缀
    const enRes = await fetch(`${portalUrl}/en-US`, {
      headers: { 'X-Forwarded-Host': 'www.yunsheng.example.com' },
    });
    const enHtml = await enRes.text();
    expect(enRes.status).toBe(200);
    expect(enHtml).toContain('href="/en-US/contact"');
    expect(enHtml).toContain('href="/en-US/products/smart-mes"');
    expect(enHtml).toContain('href="/en-US/cases/huadong-plant"');
    expect(enHtml).toContain('href="/en-US/news/edge-v4"');
    expect(enHtml).toContain('https://www.yunsheng.example.com/en-US/search?q={search_term_string}');

    const siteScopeRes = await fetch(`${portalUrl}/s/yunsheng`, {
      headers: { 'X-Forwarded-Host': '127.0.0.1' },
    });
    const siteScopeHtml = await siteScopeRes.text();
    expect(siteScopeRes.status).toBe(200);
    expect(siteScopeHtml).toContain('href="/s/yunsheng/contact"');
    expect(siteScopeHtml).toContain('href="/s/yunsheng/products/smart-mes"');
    expect(siteScopeHtml).toContain('href="/s/yunsheng/downloads"');
  });
});
