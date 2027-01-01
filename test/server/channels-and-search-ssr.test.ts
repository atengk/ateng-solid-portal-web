import http, { type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ServerBuild } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { EXT_PORTAL_ERROR_CODES } from '~/api/errors';
import type {
  PageResult,
  PortalBootstrapVO,
  PortalEntryCardVO,
  PortalEntryDetailVO,
  PortalSearchHitVO,
} from '~/api/types';
import * as entryServerModule from '~/entry.server';
import * as rootModule from '~/root';
import * as casesModule from '~/routes/cases';
import * as casesDetailModule from '~/routes/cases-detail';
import * as homeModule from '~/routes/home';
import * as newsModule from '~/routes/news';
import * as newsDetailModule from '~/routes/news-detail';
import * as notFoundModule from '~/routes/not-found';
import * as pagesDetailModule from '~/routes/pages-detail';
import * as portalLayoutModule from '~/routes/portal-layout';
import * as productsModule from '~/routes/products';
import * as productsDetailModule from '~/routes/products-detail';
import * as searchModule from '~/routes/search';
import { createPortalApp } from '../../server/app';
import { parseServerRuntimeConfig } from '../../server/env';
import { wrapRouteModule } from '../helpers/wrap-route-module';

/**
 * 接缝一（真实 Express 5 + React Router SSR 5 大内容频道与搜索闭环验收）：
 * 1. 验证产品方案、客户案例、新闻公告、品牌自定义单页、站内检索 5 大频道在 4 态 Route Scope 下的首屏 HTML、
 *    HTTP 状态码与对应分路由转义 JSON-LD（CollectionPage / SoftwareApplication / Article / NewsArticle / WebPage / BreadcrumbList）；
 * 2. 验证产品/案例/新闻列表选中分类后，经无筛选快照聚合的分类胶囊仍完整保留不丢失；
 * 3. 验证 /news/:slug 正常态与预览态双类型探测：携带有效 NOTICE previewToken 首次遇 131018 自动回探 NOTICE 返 200 +
 *    private, no-store，真正过期/错配令牌严格返 403 预览失效页；
 * 4. 验证 /search 强制下发 Cache-Control: private, no-store 与 X-Robots-Tag: noindex, nofollow 且零索引型 JSON-LD；
 * 5. 验证条目缺失 131010 统一渲染当前站点 Runtime Site Brand 页壳 404。
 *
 * @author Ateng
 * @since 2027-01-01
 */

function makeBootstrap(overrides: Partial<PortalBootstrapVO> = {}): PortalBootstrapVO {
  return {
    siteId: '5001',
    siteCode: 'acme',
    primaryDomain: 'www.acme.example.com',
    defaultLocale: 'zh-CN',
    currentLocale: 'zh-CN',
    enabledLocales: ['zh-CN', 'en-US'],
    siteName: '云升智造',
    siteTagline: '多租户数字化门户平台',
    slogan: null,
    seoTitleSuffix: '云升智造',
    seoDescription: '云升智造企业官网',
    seoKeywords: '工业云',
    themePrimaryColor: '#0F766E',
    defaultColorMode: 'light',
    logoUrl: '/storage/local/logo.png',
    darkLogoUrl: null,
    faviconUrl: null,
    icpNumber: '浙ICP备20270001号',
    icpUrl: 'https://beian.miit.gov.cn/',
    policeNumber: null,
    policeUrl: null,
    contactEmail: 'sales@acme.example.com',
    contactPhone: '400-800-5001',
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

function makeCard(overrides: Partial<PortalEntryCardVO>): PortalEntryCardVO {
  return {
    id: '100',
    entryType: 'PRODUCT',
    categoryId: '1',
    categoryCode: 'core',
    categoryName: '平台核心',
    slug: 'iam-kernel',
    localeCode: 'zh-CN',
    title: '多租户权限内核',
    summary: '企业级权限底座',
    coverUrl: null,
    isPinned: 0,
    isFeatured: 1,
    sort: 1,
    viewCount: 120,
    publishTime: '2027-01-01 08:00:00',
    updateTime: '2027-01-01 08:30:00',
    extra: null,
    extraI18n: null,
    ...overrides,
  };
}

function makeDetail(overrides: Partial<PortalEntryDetailVO>): PortalEntryDetailVO {
  return {
    id: '200',
    entryType: 'PRODUCT',
    categoryId: '1',
    categoryCode: 'core',
    categoryName: '平台核心',
    slug: 'iam-kernel',
    localeCode: 'zh-CN',
    status: 'PUBLISHED',
    title: '多租户权限内核',
    summary: '企业级权限底座摘要',
    contentMd: '## 架构优势\n\n支持行级多租户与五级数据权限。',
    coverUrl: '/storage/local/product.png',
    isPinned: 0,
    isFeatured: 1,
    sort: 1,
    viewCount: 256,
    publishTime: '2027-01-01 08:00:00',
    updateTime: '2027-01-01 09:00:00',
    seoTitle: null,
    seoDescription: null,
    seoKeywords: 'IAM,多租户',
    extra: null,
    extraI18n: {
      specs: [
        { label: '部署形态', value: '单体 / 微服务三壳' },
        { name: '数据库', value: 'MySQL 8 / PostgreSQL 18' },
      ],
    },
    relatedProducts: [],
    relatedCases: [],
    relatedDownloads: [
      {
        id: 'dl-1',
        title: '权限内核白皮书',
        summary: '完整架构指南',
        coverUrl: null,
        fileName: 'iam-whitepaper.pdf',
        fileExt: 'pdf',
        fileSize: 2_621_440,
        versionLabel: 'v1.6',
        downloadCount: 42,
      },
    ],
    prevEntry: { id: '199', entryType: 'PRODUCT', slug: 'prev-prod', title: '上一产品' },
    nextEntry: { id: '201', entryType: 'PRODUCT', slug: 'next-prod', title: '下一产品' },
    previewMode: false,
    ...overrides,
  };
}

function createChannelsServerBuild(): ServerBuild {
  const scopeConfigs = [
    { id: 'scope-site-locale', path: 's/:siteCode/:locale', prefix: 'site-locale' },
    { id: 'scope-site', path: 's/:siteCode', prefix: 'site' },
    { id: 'scope-locale', path: ':locale', prefix: 'locale' },
    { id: 'scope-root', path: undefined, prefix: 'root' },
  ];

  const childRouteSpecs: ReadonlyArray<{
    readonly suffix: string;
    readonly path?: string;
    readonly index?: boolean;
    readonly mod: unknown;
  }> = [
    { suffix: 'home', index: true, mod: homeModule },
    { suffix: 'products', path: 'products', mod: productsModule },
    { suffix: 'products-detail', path: 'products/:slug', mod: productsDetailModule },
    { suffix: 'cases', path: 'cases', mod: casesModule },
    { suffix: 'cases-detail', path: 'cases/:slug', mod: casesDetailModule },
    { suffix: 'news', path: 'news', mod: newsModule },
    { suffix: 'news-detail', path: 'news/:slug', mod: newsDetailModule },
    { suffix: 'pages-detail', path: 'pages/:slug', mod: pagesDetailModule },
    { suffix: 'search', path: 'search', mod: searchModule },
    { suffix: 'splat', path: '*', mod: notFoundModule },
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

    for (const child of childRouteSpecs) {
      const id = `${sc.prefix}-${child.suffix}`;
      assetRoutes[id] = {
        id,
        parentId: sc.id,
        ...(child.index ? { index: true } : { path: child.path }),
        module: `/assets/${id}.js`,
        hasAction: false,
        hasLoader: true,
        hasClientAction: false,
        hasClientLoader: false,
        hasClientMiddleware: false,
        hasErrorBoundary: false,
        imports: [],
        css: [],
      };
      serverRoutes[id] = {
        id,
        parentId: sc.id,
        ...(child.index ? { index: true } : { path: child.path }),
        module: wrapRouteModule(child.mod as Record<string, unknown>),
      };
    }
  }

  return {
    assets: {
      entry: { module: '/assets/entry.client.js', imports: [] },
      routes: assetRoutes,
      url: '/assets/manifest.js',
      version: 'test-channels-14c',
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

describe('5 大业务频道与站内全文搜索 SSR 闭环（接缝一）', () => {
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

  async function startChannelsApp(apiUpstream: string): Promise<string> {
    const config = parseServerRuntimeConfig(['--production'], {
      API_UPSTREAM: apiUpstream,
      PORTAL_TRUST_PROXY: 'loopback',
      PORTAL_CACHE_TTL_MS: '0',
    });
    const app = createPortalApp({
      config,
      serverBuild: createChannelsServerBuild(),
    });
    return new Promise((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => {
        servers.push(srv);
        const addr = srv.address() as AddressInfo;
        resolve(`http://127.0.0.1:${addr.port}`);
      });
    });
  }

  it('覆盖产品/案例/新闻/单页/搜索 5 大频道、稳定分类胶囊、/news/:slug 预览 131018 安全回探 NOTICE、/search 防缓存与 131010 站点壳 404', async () => {
    const allProducts: PortalEntryCardVO[] = [
      makeCard({ id: 'p1', categoryCode: 'core', categoryName: '平台核心', slug: 'iam-kernel', title: '多租户权限内核' }),
      makeCard({ id: 'p2', categoryCode: 'portal', categoryName: '门户内容', slug: 'portal-cms', title: '企业内容门户' }),
    ];
    const allCases: PortalEntryCardVO[] = [
      makeCard({
        id: 'c1',
        entryType: 'CASE',
        categoryCode: 'mfg',
        categoryName: '智能制造',
        slug: 'huadong-case',
        title: '华东精密数字化改造',
        extraI18n: { clientName: '华东精密', industry: '智能制造', metrics: [{ label: '提速', value: '42%' }] },
      }),
      makeCard({
        id: 'c2',
        entryType: 'CASE',
        categoryCode: 'saas',
        categoryName: '云服务',
        slug: 'xinghe-case',
        title: '星河数科多租户实践',
        extraI18n: { companyName: '星河数科', industry: '云服务', metrics: [{ label: '降本', value: '35%' }] },
      }),
    ];
    const allNews: PortalEntryCardVO[] = [
      makeCard({ id: 'n1', entryType: 'NEWS', categoryCode: 'release', categoryName: '版本发布', slug: 'v16-news', title: 'v1.6 新闻发布' }),
      makeCard({ id: 'n2', entryType: 'NOTICE', categoryCode: 'security', categoryName: '安全通告', slug: 'sec-notice', title: '安全升级公告', isPinned: 1 }),
    ];

    const upstreamUrl = await startHttpServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const locale = url.searchParams.get('locale') || 'zh-CN';
      const previewToken = url.searchParams.get('previewToken');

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
              previewMode: Boolean(previewToken),
            }),
          }),
        );
        return;
      }

      if (url.pathname === '/portal/entries') {
        const entryType = url.searchParams.get('entryType') || '';
        const categoryCode = url.searchParams.get('categoryCode') || '';
        const pool =
          entryType === 'PRODUCT'
            ? allProducts
            : entryType === 'CASE'
              ? allCases
              : entryType === 'NOTICE'
                ? allNews.filter((n) => n.entryType === 'NOTICE')
                : entryType === 'NEWS'
                  ? allNews.filter((n) => n.entryType === 'NEWS')
                  : allNews;

        const filtered = categoryCode
          ? pool.filter((item) => item.categoryCode === categoryCode)
          : pool;

        const page: PageResult<PortalEntryCardVO> = {
          records: filtered,
          total: filtered.length,
          size: 12,
          current: 1,
          pages: 1,
        };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 200, msg: 'ok', data: page }));
        return;
      }

      if (url.pathname === '/portal/entries/PRODUCT/iam-kernel') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 200, msg: 'ok', data: makeDetail({ entryType: 'PRODUCT', slug: 'iam-kernel' }) }));
        return;
      }

      if (url.pathname === '/portal/entries/PRODUCT/missing-prod') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            code: EXT_PORTAL_ERROR_CODES.ENTRY_NOT_FOUND,
            msg: '产品不存在',
            data: null,
          }),
        );
        return;
      }

      if (url.pathname === '/portal/entries/CASE/huadong-case') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            code: 200,
            msg: 'ok',
            data: makeDetail({
              entryType: 'CASE',
              slug: 'huadong-case',
              title: '华东精密数字化改造',
              extraI18n: {
                companyName: '华东精密集团',
                industry: '智能制造',
                metrics: [{ label: '异常响应提速', value: '42%' }],
              },
              relatedProducts: [allProducts[0]!],
            }),
          }),
        );
        return;
      }

      // /news/:slug 双类型探测场景模拟（1:1 复现后端 ADR-0002 存在性防探测行为）
      if (url.pathname === '/portal/entries/NEWS/sec-notice') {
        // 携带 previewToken 时后端先对 NEWS 表未命中以 -1L 校验令牌并抛 131018；普通态抛 131010
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            code: previewToken
              ? EXT_PORTAL_ERROR_CODES.PREVIEW_TOKEN_INVALID
              : EXT_PORTAL_ERROR_CODES.ENTRY_NOT_FOUND,
            msg: previewToken ? '预览令牌目标不匹配' : '新闻不存在',
            data: null,
          }),
        );
        return;
      }

      if (url.pathname === '/portal/entries/NOTICE/sec-notice') {
        if (previewToken && previewToken !== 'ptk_notice_valid') {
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
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            code: 200,
            msg: 'ok',
            data: makeDetail({
              entryType: 'NOTICE',
              slug: 'sec-notice',
              title: '安全升级公告',
              previewMode: previewToken === 'ptk_notice_valid',
              extraI18n: { source: '安全响应中心', author: '系统组', tags: ['安全', '升级'] },
            }),
          }),
        );
        return;
      }

      if (url.pathname === '/portal/pages/about') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            code: 200,
            msg: 'ok',
            data: makeDetail({
              entryType: 'PAGE',
              slug: 'about',
              title: '关于我们',
              contentMd: '## 公司愿景\n\n打造长期稳定演进的企业级工程基座。',
            }),
          }),
        );
        return;
      }

      if (url.pathname === '/portal/search') {
        const hitPage: PageResult<PortalSearchHitVO> = {
          records: [
            {
              id: 'h1',
              entryType: 'PRODUCT',
              categoryId: '1',
              categoryName: '平台核心',
              slug: 'iam-kernel',
              localeCode: locale,
              title: '多租户权限内核',
              snippet: '面向企业的多租户架构方案',
              coverUrl: null,
              publishTime: '2027-01-01 08:00:00',
            },
          ],
          total: 1,
          size: 12,
          current: 1,
          pages: 1,
        };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 200, msg: 'ok', data: hitPage }));
        return;
      }

      res.writeHead(404);
      res.end();
    });

    const portalUrl = await startChannelsApp(upstreamUrl);

    // 1. 产品列表选中单分类后，所有稳定分类胶囊仍完整保留 + 输出 CollectionPage/BreadcrumbList JSON-LD
    const prodListRes = await fetch(`${portalUrl}/products?category=core`, {
      headers: { 'X-Forwarded-Host': 'www.acme.example.com' },
    });
    const prodListHtml = await prodListRes.text();
    expect(prodListRes.status).toBe(200);
    expect(prodListHtml).toContain('平台核心');
    expect(prodListHtml).toContain('门户内容');
    expect(prodListHtml).toContain('多租户权限内核');
    expect(prodListHtml).not.toContain('企业内容门户');
    expect(prodListHtml).toContain('"@type":"CollectionPage"');
    expect(prodListHtml).toContain('"@type":"BreadcrumbList"');

    // 2. 产品详情（含 /en-US 作用域测试）：规格表、咨询预填链接、SoftwareApplication JSON-LD
    const prodDetailRes = await fetch(`${portalUrl}/en-US/products/iam-kernel`, {
      headers: { 'X-Forwarded-Host': 'www.acme.example.com' },
    });
    const prodDetailHtml = await prodDetailRes.text();
    expect(prodDetailRes.status).toBe(200);
    expect(prodDetailHtml).toContain('单体 / 微服务三壳');
    expect(prodDetailHtml).toContain('MySQL 8 / PostgreSQL 18');
    expect(prodDetailHtml).toContain('href="/en-US/contact?product=iam-kernel&amp;type=DEMO"');
    expect(prodDetailHtml).toContain('"@type":"SoftwareApplication"');

    // 3. 案例列表 + 详情：Article JSON-LD + companyName 宽容读取 + 量化指标
    const caseListRes = await fetch(`${portalUrl}/cases?category=mfg`, {
      headers: { 'X-Forwarded-Host': 'www.acme.example.com' },
    });
    const caseListHtml = await caseListRes.text();
    expect(caseListRes.status).toBe(200);
    expect(caseListHtml).toContain('智能制造');
    expect(caseListHtml).toContain('云服务');

    const caseDetailRes = await fetch(`${portalUrl}/cases/huadong-case`, {
      headers: { 'X-Forwarded-Host': 'www.acme.example.com' },
    });
    const caseDetailHtml = await caseDetailRes.text();
    expect(caseDetailRes.status).toBe(200);
    expect(caseDetailHtml).toContain('华东精密集团');
    expect(caseDetailHtml).toContain('42%');
    expect(caseDetailHtml).toContain('"@type":"Article"');

    // 4. 新闻列表 + /news/:slug 正常态命中 NOTICE + 预览态遇首次 131018 安全回探 NOTICE + 真过期返 403
    const newsListRes = await fetch(`${portalUrl}/news?type=NOTICE`, {
      headers: { 'X-Forwarded-Host': 'www.acme.example.com' },
    });
    const newsListHtml = await newsListRes.text();
    expect(newsListRes.status).toBe(200);
    expect(newsListHtml).toContain('版本发布');
    expect(newsListHtml).toContain('安全通告');

    const noticeNormalRes = await fetch(`${portalUrl}/news/sec-notice`, {
      headers: { 'X-Forwarded-Host': 'www.acme.example.com' },
    });
    const noticeNormalHtml = await noticeNormalRes.text();
    expect(noticeNormalRes.status).toBe(200);
    expect(noticeNormalHtml).toContain('安全升级公告');
    expect(noticeNormalHtml).toContain('"@type":"NewsArticle"');
    expect(noticeNormalHtml).toContain('rel="canonical" href="https://www.acme.example.com/news/sec-notice"');

    const noticePreviewOkRes = await fetch(
      `${portalUrl}/news/sec-notice?previewToken=ptk_notice_valid`,
      { headers: { 'X-Forwarded-Host': 'www.acme.example.com' } },
    );
    const noticePreviewOkHtml = await noticePreviewOkRes.text();
    expect(noticePreviewOkRes.status).toBe(200);
    expect(noticePreviewOkRes.headers.get('cache-control')).toBe('private, no-store');
    expect(noticePreviewOkRes.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(noticePreviewOkHtml).toContain('安全升级公告');

    const noticePreviewExpiredRes = await fetch(
      `${portalUrl}/news/sec-notice?previewToken=ptk_notice_expired`,
      { headers: { 'X-Forwarded-Host': 'www.acme.example.com' } },
    );
    expect(noticePreviewExpiredRes.status).toBe(403);
    expect(await noticePreviewExpiredRes.text()).toContain('data-portal-error="preview-403"');

    // 5. 品牌自定义单页 /pages/about：WebPage + BreadcrumbList JSON-LD
    const pageDetailRes = await fetch(`${portalUrl}/pages/about`, {
      headers: { 'X-Forwarded-Host': 'www.acme.example.com' },
    });
    const pageDetailHtml = await pageDetailRes.text();
    expect(pageDetailRes.status).toBe(200);
    expect(pageDetailHtml).toContain('关于我们');
    expect(pageDetailHtml).toContain('"@type":"WebPage"');

    // 6. 站内全文检索 /search：强制 private, no-store + noindex, nofollow 且零索引型 JSON-LD
    const searchRes = await fetch(`${portalUrl}/s/acme/search?q=多租户`, {
      headers: { 'X-Forwarded-Host': '127.0.0.1' },
    });
    const searchHtml = await searchRes.text();
    expect(searchRes.status).toBe(200);
    expect(searchRes.headers.get('cache-control')).toBe('private, no-store');
    expect(searchRes.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(searchHtml).toContain('<meta name="robots" content="noindex, nofollow"/>');
    expect(searchHtml).not.toContain('type="application/ld+json"');
    expect(searchHtml).toContain('href="/s/acme/products/iam-kernel"');

    // 7. 缺失条目 131010 统一渲染当前站点 Runtime Site Brand 页壳 404
    const missingRes = await fetch(`${portalUrl}/products/missing-prod`, {
      headers: { 'X-Forwarded-Host': 'www.acme.example.com' },
    });
    const missingHtml = await missingRes.text();
    expect(missingRes.status).toBe(404);
    expect(missingRes.headers.get('cache-control')).toBe('private, no-store');
    expect(missingHtml).toContain('data-portal-error="site-404"');
    expect(missingHtml).toContain('云升智造');
  });
});
