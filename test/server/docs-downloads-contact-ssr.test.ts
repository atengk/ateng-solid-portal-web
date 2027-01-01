import http, { type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ServerBuild } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { EXT_PORTAL_ERROR_CODES } from '~/api/errors';
import type {
  PageResult,
  PortalBootstrapVO,
  PortalDocTreeNodeVO,
  PortalDownloadVO,
  PortalEntryDetailVO,
} from '~/api/types';
import * as entryServerModule from '~/entry.server';
import * as rootModule from '~/root';
import * as contactModule from '~/routes/contact';
import * as docsModule from '~/routes/docs';
import * as docsDetailModule from '~/routes/docs-detail';
import * as downloadsModule from '~/routes/downloads';
import * as homeModule from '~/routes/home';
import * as notFoundModule from '~/routes/not-found';
import * as portalLayoutModule from '~/routes/portal-layout';
import { createPortalApp } from '../../server/app';
import { parseServerRuntimeConfig } from '../../server/env';
import { wrapRouteModule } from '../helpers/wrap-route-module';

/**
 * 接缝一（真实 Express 5 + React Router SSR 帮助文档、资料下载与商务留资闭环验收）：
 * 1. 验证 `/docs` 有文档时 302 跳转深度优先首篇并继承 4 态作用域与查询串，空树渲染友好空态；
 * 2. 验证 `/docs/:slug` 输出三栏结构、未分类 `general` 节点与 `TechArticle` JSON-LD，
 *    且携带 `previewToken` 时目录树返回维护态 `131002` 仍安全降级为空树正常渲染草稿正文；
 * 3. 验证 `/contact` 强制下发 `Cache-Control: private, no-store`、输出 `ContactPage` JSON-LD，
 *    且 SSR 阶段零调用后端 `/portal/captcha`；
 * 4. 验证 `/downloads` 输出宽卡片、稳定分类胶囊与 `CollectionPage` JSON-LD。
 *
 * @author Ateng
 * @since 2027-01-01
 */

function makeBootstrap(overrides: Partial<PortalBootstrapVO> = {}): PortalBootstrapVO {
  return {
    siteId: '6001',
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
    logoUrl: null,
    darkLogoUrl: null,
    faviconUrl: null,
    icpNumber: null,
    icpUrl: null,
    policeNumber: null,
    policeUrl: null,
    contactEmail: 'sales@acme.example.com',
    contactPhone: '400-800-6001',
    contactAddress: '杭州市西湖区',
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

function createInteractiveChannelsBuild(): ServerBuild {
  const scopeConfigs = [
    { id: 'scope-site-locale', path: 's/:siteCode/:locale', prefix: 'site-locale' },
    { id: 'scope-site', path: 's/:siteCode', prefix: 'site' },
    { id: 'scope-locale', path: ':locale', prefix: 'locale' },
    { id: 'scope-root', path: undefined, prefix: 'root' },
  ];

  const childSpecs: ReadonlyArray<{
    readonly suffix: string;
    readonly path?: string;
    readonly index?: boolean;
    readonly mod: unknown;
  }> = [
    { suffix: 'home', index: true, mod: homeModule },
    { suffix: 'docs', path: 'docs', mod: docsModule },
    { suffix: 'docs-detail', path: 'docs/:slug', mod: docsDetailModule },
    { suffix: 'downloads', path: 'downloads', mod: downloadsModule },
    { suffix: 'contact', path: 'contact', mod: contactModule },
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

    for (const child of childSpecs) {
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
      version: 'test-docs-dl-contact-14c',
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

describe('帮助文档中心、资料下载中心与留资页 SSR 闭环（接缝一）', () => {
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

  async function startPortalApp(apiUpstream: string): Promise<string> {
    const config = parseServerRuntimeConfig(['--production'], {
      API_UPSTREAM: apiUpstream,
      PORTAL_TRUST_PROXY: 'loopback',
      PORTAL_CACHE_TTL_MS: '0',
    });
    const app = createPortalApp({
      config,
      serverBuild: createInteractiveChannelsBuild(),
    });
    return new Promise((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => {
        servers.push(srv);
        const addr = srv.address() as AddressInfo;
        resolve(`http://127.0.0.1:${addr.port}`);
      });
    });
  }

  it('覆盖 /docs 302 与空态、/docs/:slug 维护态预览降级、/downloads 列表与 /contact 零 SSR 验证码调用', async () => {
    let captchaHitCount = 0;

    const sampleTree: PortalDocTreeNodeVO[] = [
      {
        categoryId: '10',
        parentId: '0',
        code: 'getting-started',
        name: '快速开始',
        sort: 1,
        status: 1,
        children: [],
        docs: [
          {
            id: 'd1',
            categoryId: '10',
            slug: 'quick-start',
            title: '5 分钟快速接入',
            status: 'PUBLISHED',
            sort: 1,
            availableLocales: ['zh-CN', 'en-US'],
          },
        ],
      },
      {
        categoryId: '0',
        parentId: '0',
        code: 'general',
        name: '文档',
        sort: 9999,
        status: 1,
        children: [],
        docs: [
          {
            id: 'd2',
            categoryId: null,
            slug: 'faq-notes',
            title: '未分类补充说明',
            status: 'PUBLISHED',
            sort: 2,
            availableLocales: ['zh-CN'],
          },
        ],
      },
    ];

    const sampleDownloads: PageResult<PortalDownloadVO> = {
      records: [
        {
          id: 'dl-101',
          categoryId: '1',
          categoryCode: 'whitepaper',
          categoryName: '架构白皮书',
          title: '企业门户架构白皮书 2027',
          summary: '详解多租户隔离与真 SSR 落地',
          coverUrl: null,
          fileName: 'portal-whitepaper-2027.pdf',
          fileExt: 'pdf',
          fileSize: 4_800_000,
          versionLabel: 'v1.6',
          sort: 1,
          downloadCount: 320,
          updateTime: '2027-01-01 08:00:00',
        },
      ],
      total: 1,
      size: 12,
      current: 1,
      pages: 1,
    };

    const upstreamUrl = await startHttpServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const host = String(req.headers['x-portal-host'] ?? '');
      const locale = url.searchParams.get('locale') || 'zh-CN';
      const previewToken = url.searchParams.get('previewToken');

      if (url.pathname === '/portal/captcha') {
        captchaHitCount += 1;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 200, msg: 'ok', data: { captchaKey: 'bad', imageBase64: '', expireSeconds: 60 } }));
        return;
      }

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

      if (url.pathname === '/portal/docs/tree') {
        if (host === 'empty-docs.example.com') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ code: 200, msg: 'ok', data: [] }));
          return;
        }
        // 维护态模拟：非预览态或目录树直接返回 131002
        if (host === 'maint-preview.example.com') {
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
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 200, msg: 'ok', data: sampleTree }));
        return;
      }

      if (url.pathname === '/portal/entries/DOC/quick-start') {
        const docDetail: PortalEntryDetailVO = {
          id: 'd1',
          entryType: 'DOC',
          categoryId: '10',
          categoryCode: 'getting-started',
          categoryName: '快速开始',
          slug: 'quick-start',
          localeCode: locale,
          status: previewToken ? 'DRAFT' : 'PUBLISHED',
          title: '5 分钟快速接入',
          summary: '开发者快速部署指引',
          contentMd: '## 环境准备\n\n安装 Node 22 与 pnpm 11。\n\n### 启动服务\n\n```bash\npnpm dev\n```',
          coverUrl: null,
          isPinned: 0,
          isFeatured: 0,
          sort: 1,
          viewCount: 88,
          publishTime: '2027-01-01 08:00:00',
          updateTime: '2027-01-01 09:00:00',
          seoTitle: null,
          seoDescription: null,
          seoKeywords: '文档,接入',
          extra: null,
          extraI18n: null,
          relatedProducts: [],
          relatedCases: [],
          relatedDownloads: [],
          prevEntry: null,
          nextEntry: { id: 'd2', entryType: 'DOC', slug: 'faq-notes', title: '未分类补充说明' },
          previewMode: Boolean(previewToken),
        };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 200, msg: 'ok', data: docDetail }));
        return;
      }

      if (url.pathname === '/portal/downloads') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 200, msg: 'ok', data: sampleDownloads }));
        return;
      }

      if (url.pathname === '/portal/entries') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            code: 200,
            msg: 'ok',
            data: { records: [], total: 0, size: 50, current: 1, pages: 0 },
          }),
        );
        return;
      }

      res.writeHead(404);
      res.end();
    });

    const portalUrl = await startPortalApp(upstreamUrl);

    // 1. /docs 有文档时 302 跳转至首篇（继承 /en-US 作用域与查询串）
    const docsRedirectRes = await fetch(`${portalUrl}/en-US/docs?ref=nav`, {
      redirect: 'manual',
      headers: { 'X-Forwarded-Host': 'www.acme.example.com' },
    });
    expect(docsRedirectRes.status).toBe(302);
    expect(docsRedirectRes.headers.get('location')).toBe('/en-US/docs/quick-start?ref=nav');

    // 2. /docs 空树时渲染空态引导页
    const docsEmptyRes = await fetch(`${portalUrl}/docs`, {
      headers: { 'X-Forwarded-Host': 'empty-docs.example.com' },
    });
    const docsEmptyHtml = await docsEmptyRes.text();
    expect(docsEmptyRes.status).toBe(200);
    expect(docsEmptyHtml).toContain('data-portal-channel="docs-empty"');

    // 3. /docs/:slug 三栏结构 + 未分类 general 节点 + TechArticle JSON-LD
    const docDetailRes = await fetch(`${portalUrl}/docs/quick-start`, {
      headers: { 'X-Forwarded-Host': 'www.acme.example.com' },
    });
    const docDetailHtml = await docDetailRes.text();
    expect(docDetailRes.status).toBe(200);
    expect(docDetailHtml).toContain('data-portal-docs-sidebar="true"');
    expect(docDetailHtml).toContain('data-portal-doc-category="general"');
    expect(docDetailHtml).toContain('"@type":"TechArticle"');
    expect(docDetailHtml).toContain('环境准备');

    // 4. 携带 previewToken 且目录树返回维护态 131002 时仍安全降级为空树正常渲染草稿正文
    const maintPreviewRes = await fetch(
      `${portalUrl}/docs/quick-start?previewToken=ptk_doc_draft`,
      { headers: { 'X-Forwarded-Host': 'maint-preview.example.com' } },
    );
    const maintPreviewHtml = await maintPreviewRes.text();
    expect(maintPreviewRes.status).toBe(200);
    expect(maintPreviewRes.headers.get('cache-control')).toBe('private, no-store');
    expect(maintPreviewRes.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(maintPreviewHtml).toContain('5 分钟快速接入');

    // 5. /downloads 输出分页卡片与 CollectionPage JSON-LD
    const dlRes = await fetch(`${portalUrl}/downloads`, {
      headers: { 'X-Forwarded-Host': 'www.acme.example.com' },
    });
    const dlHtml = await dlRes.text();
    expect(dlRes.status).toBe(200);
    expect(dlHtml).toContain('企业门户架构白皮书 2027');
    expect(dlHtml).toContain('架构白皮书');
    expect(dlHtml).toContain('"@type":"CollectionPage"');

    // 6. /contact 强制 private, no-store、输出 ContactPage JSON-LD 且 SSR 过程零调用 /portal/captcha
    const contactRes = await fetch(`${portalUrl}/contact?product=iam-kernel&type=LICENSE`, {
      headers: { 'X-Forwarded-Host': 'www.acme.example.com' },
    });
    const contactHtml = await contactRes.text();
    expect(contactRes.status).toBe(200);
    expect(contactRes.headers.get('cache-control')).toBe('private, no-store');
    expect(contactHtml).toContain('"@type":"ContactPage"');
    expect(contactHtml).toContain('data-portal-honeypot="true"');
    expect(captchaHitCount).toBe(0);
  });
});
