import http, { type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { RouterContextProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { createPortalServerClient } from '../../app/api/client.server';
import { EXT_PORTAL_ERROR_CODES, PortalApiError } from '../../app/api/errors';
import type { PortalBootstrapVO } from '../../app/api/types';
import { PortalThreeDimCache } from '../../app/lib/cache.server';
import {
  portalCacheContext,
  runtimeConfigContext,
  trustedRequestMetaContext,
} from '../../app/lib/context.server';
import { loadPortalUiMessages } from '../../app/lib/i18n.server';
import { loader as portalLayoutLoader } from '../../app/routes/portal-layout';
import { parseServerRuntimeConfig } from '../../server/env';

/**
 * 接缝一：三维双模缓存（Single-Flight / ETag 304 / TTL=0 条件回源 / 跨租户隔离）、
 * 全量 12 项 /portal/** 公开契约、ext-i18n 静默弱联动与 portal-layout 301/404/noindex 行为验证。
 *
 * @author Ateng
 * @since 2027-01-01
 */

function makeBootstrap(overrides: Partial<PortalBootstrapVO> = {}): PortalBootstrapVO {
  return {
    siteId: '700001',
    siteCode: '000000',
    primaryDomain: 'www.acme.com',
    defaultLocale: 'zh-CN',
    currentLocale: 'zh-CN',
    enabledLocales: ['zh-CN', 'en-US'],
    siteName: 'Demo Portal',
    siteTagline: '企业级开源门户',
    slogan: null,
    seoTitleSuffix: null,
    seoDescription: null,
    seoKeywords: null,
    themePrimaryColor: '#1D4ED8',
    defaultColorMode: 'system',
    logoUrl: null,
    darkLogoUrl: null,
    faviconUrl: null,
    icpNumber: null,
    icpUrl: null,
    policeNumber: null,
    policeUrl: null,
    contactEmail: null,
    contactPhone: null,
    contactAddress: null,
    copyrightText: null,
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

describe('三维双模缓存、12 项公开契约、ext-i18n 弱联动与路由加载器（接缝一）', () => {
  const servers: Server[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const srv = servers.pop();
      if (!srv) continue;
      await new Promise<void>((resolve, reject) => {
        srv.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });

  async function startServer(
    handler: (req: http.IncomingMessage, res: http.ServerResponse, body: string) => void,
  ): Promise<string> {
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => handler(req, res, Buffer.concat(chunks).toString('utf8')));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push(server);
    const address = server.address() as AddressInfo;
    return `http://127.0.0.1:${address.port}`;
  }

  it('并发穿透经 Single-Flight 合并为 1 次回源，过期后携 If-None-Match 命中 304 复用内存数据', async () => {
    let clock = 10_000;
    let upstreamHits = 0;
    let notModifiedHits = 0;

    const baseUrl = await startServer((req, res) => {
      upstreamHits += 1;
      const etag = '"v1-acme"';
      if (req.headers['if-none-match'] === etag) {
        notModifiedHits += 1;
        res.writeHead(304, { ETag: etag });
        res.end();
        return;
      }
      setTimeout(() => {
        res.writeHead(200, {
          'Content-Type': 'application/json',
          ETag: etag,
        });
        res.end(JSON.stringify({ code: 200, msg: 'ok', data: makeBootstrap({ siteName: 'Acme' }) }));
      }, 30);
    });

    const config = parseServerRuntimeConfig(['--production'], {
      API_UPSTREAM: baseUrl,
      PORTAL_CACHE_TTL_MS: '30000',
    });
    const cache = new PortalThreeDimCache({
      maxEntries: 100,
      defaultTtlMs: config.cacheTtlMs,
      now: () => clock,
    });

    const client = createPortalServerClient({
      config,
      cache,
      requestMeta: {
        remoteAddress: '127.0.0.1',
        trustedPeer: true,
        incomingHost: 'www.acme.com',
        incomingProto: 'https',
        forwardedFor: '127.0.0.1',
        clientIp: '127.0.0.1',
      },
    });

    // 1. 并发 5 次请求合并为 1 次真实上游回源
    const concurrent = await Promise.all(Array.from({ length: 5 }, () => client.getBootstrap()));
    expect(concurrent.every((item) => item.siteName === 'Acme')).toBe(true);
    expect(upstreamHits).toBe(1);

    // 2. 新鲜期内（+10s）零回源
    clock += 10_000;
    const hitInTtl = await client.getBootstrap();
    expect(hitInTtl.siteName).toBe('Acme');
    expect(upstreamHits).toBe(1);

    // 3. TTL 过期后（+35s）携 If-None-Match 命中 304 续期
    clock += 35_000;
    const revalidated = await client.getBootstrap();
    expect(revalidated.siteName).toBe('Acme');
    expect(upstreamHits).toBe(2);
    expect(notModifiedHits).toBe(1);
  });

  it('PORTAL_CACHE_TTL_MS=0 每次条件回源立即感知上游变更与租户停用，错误与预览永不缓存', async () => {
    let version = 1;
    let tenantDisabled = false;
    let hits = 0;

    const baseUrl = await startServer((req, res) => {
      hits += 1;
      if (tenantDisabled) {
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
      const etag = `"v${version}"`;
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { ETag: etag });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: etag });
      res.end(
        JSON.stringify({
          code: 200,
          msg: 'ok',
          data: makeBootstrap({ siteName: `Tenant-V${version}`, siteVersion: version }),
        }),
      );
    });

    const config = parseServerRuntimeConfig([], {
      API_UPSTREAM: baseUrl,
      PORTAL_CACHE_TTL_MS: '0',
    });
    const cache = new PortalThreeDimCache({ maxEntries: 100, defaultTtlMs: 0 });

    const client = createPortalServerClient({
      config,
      cache,
      requestMeta: {
        remoteAddress: '127.0.0.1',
        trustedPeer: true,
        incomingHost: 'www.tenant-a.com',
        incomingProto: 'https',
        forwardedFor: '127.0.0.1',
        clientIp: '127.0.0.1',
      },
    });

    expect((await client.getBootstrap()).siteName).toBe('Tenant-V1');
    // 未改走 304
    expect((await client.getBootstrap()).siteName).toBe('Tenant-V1');
    expect(hits).toBe(2);

    // 发布新版立即生效
    version = 2;
    expect((await client.getBootstrap()).siteName).toBe('Tenant-V2');

    // 停用租户立即拦截 131003 且驱逐旧缓存
    tenantDisabled = true;
    await expect(client.getBootstrap()).rejects.toMatchObject({
      code: EXT_PORTAL_ERROR_CODES.TENANT_UNAVAILABLE,
      httpStatus: 404,
    });
    expect(cache.size()).toBe(0);

    // 恢复后预览请求绕过缓存不写入条目
    tenantDisabled = false;
    const previewClient = createPortalServerClient({
      config,
      cache,
      previewToken: 'ptk_demo_token',
      requestMeta: {
        remoteAddress: '127.0.0.1',
        trustedPeer: true,
        incomingHost: 'www.tenant-a.com',
        incomingProto: 'https',
        forwardedFor: '127.0.0.1',
        clientIp: '127.0.0.1',
      },
    });
    expect((await previewClient.getBootstrap()).siteName).toBe('Tenant-V2');
    expect(cache.size()).toBe(0);
  });

  it('ext-i18n 关闭或超时静默回退内置静态词典并写入 60s 负缓存，可用态仅覆写 portal.* 词条', async () => {
    let clock = 5_000;
    let i18nMode: 'disabled' | 'slow' | 'ok' = 'disabled';
    let hits = 0;

    const baseUrl = await startServer((_req, res) => {
      hits += 1;
      if (i18nMode === 'disabled') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 404, msg: 'not enabled', data: null }));
        return;
      }
      if (i18nMode === 'slow') {
        setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ code: 200, msg: 'ok', data: { messages: {} } }));
        }, 400);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: '"i18n-1"' });
      res.end(
        JSON.stringify({
          code: 200,
          msg: 'ok',
          data: {
            locale: 'zh-CN',
            defaultLocale: 'zh-CN',
            tenantId: '0',
            etag: '"i18n-1"',
            messages: {
              'portal.nav.home': '官网首页',
              'sys.user.title': '严禁混入非门户键',
            },
          },
        }),
      );
    });

    const config = parseServerRuntimeConfig(['--production'], {
      API_UPSTREAM: baseUrl,
      PORTAL_I18N_TIMEOUT_MS: '150',
    });
    const cache = new PortalThreeDimCache({
      maxEntries: 50,
      defaultTtlMs: 30_000,
      now: () => clock,
    });

    // 1. ext-i18n 关闭 -> 回落内置词典且 60s 内不重复试探
    const fallback1 = await loadPortalUiMessages({ config, cache, locale: 'zh-CN' });
    expect(fallback1['portal.nav.home']).toBe('首页');
    const fallback2 = await loadPortalUiMessages({ config, cache, locale: 'zh-CN' });
    expect(fallback2['portal.nav.home']).toBe('首页');
    expect(hits).toBe(1);

    // 2. 60s 负缓存过期后遇慢响应超时，再次静默降级
    clock += 61_000;
    i18nMode = 'slow';
    const slowFallback = await loadPortalUiMessages({ config, cache, locale: 'zh-CN' });
    expect(slowFallback['portal.nav.home']).toBe('首页');
    expect(hits).toBe(2);

    // 3. 恢复可用后仅覆写 portal.* 词条
    clock += 61_000;
    i18nMode = 'ok';
    const merged = await loadPortalUiMessages({ config, cache, locale: 'zh-CN' });
    expect(merged['portal.nav.home']).toBe('官网首页');
    expect(merged['sys.user.title']).toBeUndefined();
  });

  it('portal-layout loader 覆盖 12 项契约调用、defaultLocale 301 归一、131004 404 与 /s/:siteCode noindex', async () => {
    const calledPaths: string[] = [];

    const baseUrl = await startServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      calledPaths.push(`${req.method} ${url.pathname}`);

      if (url.pathname === '/public/ext/i18n/bundle') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 404, msg: 'disabled', data: null }));
        return;
      }

      if (url.pathname === '/portal/bootstrap') {
        const reqLocale = url.searchParams.get('locale');
        if (reqLocale === 'fr-FR') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              code: EXT_PORTAL_ERROR_CODES.LOCALE_NOT_ENABLED,
              msg: '未启用语种',
              data: null,
            }),
          );
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json', ETag: '"bs-1"' });
        res.end(
          JSON.stringify({
            code: 200,
            msg: 'ok',
            data: makeBootstrap({
              siteCode: String(req.headers['x-portal-site-code'] || '000000'),
              defaultLocale: 'en-US',
              currentLocale: reqLocale || 'en-US',
              enabledLocales: ['en-US', 'zh-CN'],
            }),
          }),
        );
        return;
      }

      // 其余公开端点返回对应最小合规结构
      const emptyPage = { records: [], total: 0, size: 12, current: 1, pages: 0 };
      let dataPayload: unknown = emptyPage;
      if (url.pathname === '/portal/home') {
        dataPayload = { siteId: '1', siteCode: '000000', currentLocale: 'en-US', siteVersion: 1, previewMode: false, blocks: [] };
      } else if (url.pathname.startsWith('/portal/pages/') || url.pathname.startsWith('/portal/entries/')) {
        dataPayload = { id: '1', entryType: 'PAGE', slug: 'about', localeCode: 'en-US', status: 'PUBLISHED', title: 'About', contentMd: '# About', isPinned: 0, isFeatured: 0, sort: 0, viewCount: 0, relatedProducts: [], relatedCases: [], relatedDownloads: [], prevEntry: null, nextEntry: null, previewMode: false };
      } else if (url.pathname === '/portal/docs/tree') {
        dataPayload = [];
      } else if (url.pathname.endsWith('/url')) {
        dataPayload = { id: '1', url: 'https://cdn.example.com/a.pdf', fileName: 'a.pdf', fileExt: 'pdf', fileSize: 1024, downloadCount: 1, presigned: false, expiresInSeconds: 0 };
      } else if (url.pathname === '/portal/sitemap-data') {
        dataPayload = { primaryDomain: 'www.acme.com', defaultLocale: 'en-US', enabledLocales: ['en-US'], entries: [] };
      } else if (url.pathname === '/portal/captcha') {
        dataPayload = { captchaKey: 'k1', imageBase64: 'data:image/svg+xml;base64,AA==', expireSeconds: 180 };
      } else if (url.pathname === '/portal/leads') {
        dataPayload = { leadId: '9001', createdAt: '2027-01-01 08:00:00' };
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: 200, msg: 'ok', data: dataPayload }));
    });

    const config = parseServerRuntimeConfig(['--production'], { API_UPSTREAM: baseUrl });
    const cache = new PortalThreeDimCache({ maxEntries: 100, defaultTtlMs: 30_000 });
    const meta = {
      remoteAddress: '127.0.0.1',
      trustedPeer: true,
      incomingHost: 'www.acme.com',
      incomingProto: 'https' as const,
      forwardedFor: '127.0.0.1',
      clientIp: '127.0.0.1',
    };

    // 1. 验证全部 12 项公开契约方法均可端到端正常解包
    const client = createPortalServerClient({ config, cache, requestMeta: meta });
    await client.getBootstrap();
    await client.getHome();
    await client.getPageBySlug('about');
    await client.pageEntries({ entryType: 'NEWS,NOTICE' });
    await client.getEntryDetail('PRODUCT', 'cloud');
    await client.getDocTree();
    await client.pageDownloads();
    await client.getDownloadUrl('100');
    await client.search({ keyword: 'solid' });
    await client.getSitemapData();
    await client.getCaptcha();
    const submitted = await client.submitLead({ contactName: 'Tom', companyName: 'Acme', email: 'tom@acme.com' });
    expect(submitted.leadId).toBe('9001');
    expect(calledPaths).toContain('POST /portal/leads');

    // 2. 验证 portal-layout 对动态 defaultLocale (en-US) 返回 301 永久重定向
    const ctx = new RouterContextProvider();
    ctx.set(runtimeConfigContext, config);
    ctx.set(portalCacheContext, cache);
    ctx.set(trustedRequestMetaContext, meta);

    let thrownRedirect: unknown;
    try {
      const req1 = new Request('https://www.acme.com/en-US?ref=home');
      await portalLayoutLoader({
        request: req1,
        url: new URL(req1.url),
        pattern: '/:locale',
        params: { locale: 'en-US' },
        context: ctx,
      });
    } catch (err) {
      thrownRedirect = err;
    }
    expect(thrownRedirect).toBeInstanceOf(Response);
    expect((thrownRedirect as Response).status).toBe(301);
    expect((thrownRedirect as Response).headers.get('location')).toBe('/?ref=home');

    // 3. 验证 /s/:siteCode 返回 X-Robots-Tag: noindex, nofollow
    const req2 = new Request('https://www.acme.com/s/acme');
    const siteResp = await portalLayoutLoader({
      request: req2,
      url: new URL(req2.url),
      pattern: '/s/:siteCode',
      params: { siteCode: 'acme' },
      context: ctx,
    });
    expect(siteResp.init?.headers).toBeDefined();
    expect(new Headers(siteResp.init?.headers).get('x-robots-tag')).toBe('noindex, nofollow');

    // 4. 验证未启用语种返回 404 + noindex
    let thrownLocaleError: unknown;
    try {
      const req3 = new Request('https://www.acme.com/fr-FR');
      await portalLayoutLoader({
        request: req3,
        url: new URL(req3.url),
        pattern: '/:locale',
        params: { locale: 'fr-FR' },
        context: ctx,
      });
    } catch (err) {
      thrownLocaleError = err;
    }
    expect((thrownLocaleError as { init?: { status?: number } })?.init?.status).toBe(404);
    expect(PortalApiError).toBeDefined();
  });
});
