import http, { type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ServerBuild } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildDefaultLocaleCanonicalRedirect,
  parseRouteScope,
  portalHref,
} from '../../app/lib/route-scope';
import { createPortalApp } from '../../server/app';
import { parseServerRuntimeConfig } from '../../server/env';
import { normalizeIncomingHost, normalizeOptionalSiteCode, resolveSiteHostKey } from '../../server/host';

/**
 * 接缝一（主接缝）：进程内真实 Express 5 Scoped Portal Proxy 与回环假上游集成验证。
 * 覆盖白名单放行与越权拦截、64KB 留资请求体上限、入站伪造/鉴权头全量剥离、
 * PORTAL_TRUST_PROXY 授信裁决、host:/site: 互斥透传与 4 态 Route Scope 路径计算。
 *
 * @author Ateng
 * @since 2027-01-01
 */

interface RecordedUpstreamRequest {
  readonly method: string;
  readonly url: string;
  readonly headers: IncomingMessage['headers'];
  readonly body: string;
}

async function startFakeUpstream(
  handler?: (req: RecordedUpstreamRequest, res: http.ServerResponse) => void,
): Promise<{
  readonly server: Server;
  readonly baseUrl: string;
  readonly recorded: RecordedUpstreamRequest[];
}> {
  const recorded: RecordedUpstreamRequest[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const record: RecordedUpstreamRequest = {
        method: req.method ?? 'GET',
        url: req.url ?? '/',
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      };
      recorded.push(record);
      if (handler) {
        handler(record, res);
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'private, no-store',
        'Set-Cookie': 'upstream_secret=should_be_stripped; Path=/',
      });
      res.end(JSON.stringify({ code: 200, msg: 'ok', data: { ok: true } }));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${address.port}`, recorded };
}

async function startPortalServer(app: ReturnType<typeof createPortalApp>): Promise<{
  readonly server: Server;
  readonly baseUrl: string;
}> {
  const server = await new Promise<Server>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const address = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

async function closeAll(servers: Server[]): Promise<void> {
  while (servers.length > 0) {
    const srv = servers.pop();
    if (!srv) continue;
    await new Promise<void>((resolve, reject) => {
      srv.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

const DUMMY_BUILD = {
  assets: { entry: { module: '/entry.js', imports: [] }, routes: {}, url: '/m.js', version: '1' },
  assetsBuildDirectory: 'build/client',
  basename: '/',
  entry: { module: { default: () => new Response('ok') } },
  future: {},
  isSpaMode: false,
  publicPath: '/',
  routes: {},
  ssr: true,
} as unknown as ServerBuild;

describe('Scoped Portal Proxy、代理信任与 Route Scope（接缝一）', () => {
  const servers: Server[] = [];

  afterEach(async () => {
    await closeAll(servers);
  });

  it('主机名与站点编码归一化对齐后端规则，并严格维持 host:/site: 互斥', () => {
    expect(normalizeIncomingHost('WWW.Acme.COM:8443., proxy.local')).toBe('www.acme.com');
    expect(normalizeIncomingHost('[::1]:8080')).toBeNull();
    expect(normalizeIncomingHost('bad/host')).toBeNull();
    expect(normalizeOptionalSiteCode('  Acme_01  ')).toBe('acme_01');
    expect(normalizeOptionalSiteCode('bad/code')).toBeNull();

    const siteMode = resolveSiteHostKey({
      siteCode: 'tenant-b',
      incomingHost: 'www.tenant-a.com',
    });
    expect(siteMode).toEqual({
      mode: 'site',
      siteHostKey: 'site:tenant-b',
      siteCode: 'tenant-b',
      portalHost: null,
    });

    const hostMode = resolveSiteHostKey({
      siteCode: null,
      incomingHost: 'www.tenant-a.com',
    });
    expect(hostMode).toEqual({
      mode: 'host',
      siteHostKey: 'host:www.tenant-a.com',
      siteCode: null,
      portalHost: 'www.tenant-a.com',
    });
  });

  it('白名单放行公开读与 POST /portal/leads，拒止 /admin/**、/app/**、越权写及超 64KB 请求体', async () => {
    const upstream = await startFakeUpstream();
    servers.push(upstream.server);

    const config = parseServerRuntimeConfig(['--production'], {
      API_UPSTREAM: upstream.baseUrl,
      PORTAL_TRUST_PROXY: 'loopback',
    });
    const portal = await startPortalServer(createPortalApp({ config, serverBuild: DUMMY_BUILD }));
    servers.push(portal.server);

    // 1. 允许 GET 公开三前缀与 POST /portal/leads
    const captchaRes = await fetch(`${portal.baseUrl}/portal/captcha`);
    expect(captchaRes.status).toBe(200);
    expect(captchaRes.headers.get('set-cookie')).toBeNull();

    const i18nRes = await fetch(`${portal.baseUrl}/public/ext/i18n/bundle?lang=zh-CN`);
    expect(i18nRes.status).toBe(200);

    const downloadRes = await fetch(`${portal.baseUrl}/storage/local/download?token=abc`);
    expect(downloadRes.status).toBe(200);

    const leadRes = await fetch(`${portal.baseUrl}/portal/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contactName: '张三', companyName: '云杉科技', phone: '13800138000' }),
    });
    expect(leadRes.status).toBe(200);

    // 2. 严禁放行 /admin/**、/app/**、/open/**
    for (const forbiddenPath of ['/admin/system/user/page', '/app/member/profile', '/open/v1/ping']) {
      const blocked = await fetch(`${portal.baseUrl}${forbiddenPath}`);
      expect(blocked.status).toBe(404);
    }

    // 3. 严禁越权方法
    const wrongMethod = await fetch(`${portal.baseUrl}/portal/bootstrap`, { method: 'POST' });
    expect(wrongMethod.status).toBe(405);
    const deleteLead = await fetch(`${portal.baseUrl}/portal/leads`, { method: 'DELETE' });
    expect(deleteLead.status).toBe(405);

    // 4. 超过 64KB 的留资请求体返回 413
    const oversizedPayload = JSON.stringify({ requirement: 'x'.repeat(70 * 1024) });
    const tooLarge = await fetch(`${portal.baseUrl}/portal/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: oversizedPayload,
    });
    expect(tooLarge.status).toBe(413);
    expect(upstream.recorded.length).toBe(4);
  });

  it('全量剥离入站伪造主机头与鉴权凭据，遵循 PORTAL_TRUST_PROXY 与 host:/site: 互斥规则', async () => {
    const upstream = await startFakeUpstream();
    servers.push(upstream.server);

    // 场景 A：PORTAL_TRUST_PROXY=loopback（回环采信 X-Forwarded-Host，仍强制剥离客户端伪造 X-Portal-Host 与凭据）
    const trustedConfig = parseServerRuntimeConfig(['--production'], {
      API_UPSTREAM: upstream.baseUrl,
      PORTAL_TRUST_PROXY: 'loopback',
    });
    const trustedPortal = await startPortalServer(
      createPortalApp({ config: trustedConfig, serverBuild: DUMMY_BUILD }),
    );
    servers.push(trustedPortal.server);

    await fetch(`${trustedPortal.baseUrl}/portal/captcha`, {
      headers: {
        'X-Forwarded-Host': 'www.tenant-a.com',
        'X-Forwarded-For': '203.0.113.9',
        'X-Portal-Host': 'spoofed-evil.com',
        'satoken-admin': 'leaked-admin-token',
        'satoken-app': 'leaked-app-token',
        'X-Tenant-Id': '999',
        Authorization: 'Bearer secret',
        Cookie: 'session=abc',
      },
    });

    const firstUpstream = upstream.recorded[0];
    expect(firstUpstream?.headers['x-portal-host']).toBe('www.tenant-a.com');
    expect(firstUpstream?.headers['x-portal-site-code']).toBeUndefined();
    expect(firstUpstream?.headers['satoken-admin']).toBeUndefined();
    expect(firstUpstream?.headers['satoken-app']).toBeUndefined();
    expect(firstUpstream?.headers['x-tenant-id']).toBeUndefined();
    expect(firstUpstream?.headers.authorization).toBeUndefined();
    expect(firstUpstream?.headers.cookie).toBeUndefined();
    expect(String(firstUpstream?.headers['x-forwarded-for'])).toContain('203.0.113.9');

    // 场景 B：已绑域名下携带合法 X-Portal-Site-Code 时严格互斥，不发送 X-Portal-Host
    await fetch(`${trustedPortal.baseUrl}/portal/leads`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-Host': 'www.tenant-a.com',
        'X-Portal-Site-Code': 'tenant-b',
      },
      body: JSON.stringify({ contactName: '李四', companyName: '星海', email: 'a@b.com' }),
    });

    const secondUpstream = upstream.recorded[1];
    expect(secondUpstream?.headers['x-portal-site-code']).toBe('tenant-b');
    expect(secondUpstream?.headers['x-portal-host']).toBeUndefined();

    // 场景 C：PORTAL_TRUST_PROXY=false（非授信来源物理忽略伪造 X-Forwarded-Host 与 X-Forwarded-For）
    const untrustedConfig = parseServerRuntimeConfig(['--production'], {
      API_UPSTREAM: upstream.baseUrl,
      PORTAL_TRUST_PROXY: 'false',
    });
    const untrustedPortal = await startPortalServer(
      createPortalApp({ config: untrustedConfig, serverBuild: DUMMY_BUILD }),
    );
    servers.push(untrustedPortal.server);

    await fetch(`${untrustedPortal.baseUrl}/portal/captcha`, {
      headers: {
        'X-Forwarded-Host': 'spoofed-tenant.com',
        'X-Forwarded-For': '198.51.100.77',
      },
    });

    const thirdUpstream = upstream.recorded[2];
    expect(thirdUpstream?.headers['x-portal-host']).toBe('127.0.0.1');
    expect(String(thirdUpstream?.headers['x-forwarded-for'])).not.toContain('198.51.100.77');
  });

  it('共享 4 态 Route Scope 准确解析路径、构造 portalHref 与生成 defaultLocale 301 归一目标', () => {
    expect(parseRouteScope('/s/acme/en-US/products/cloud')).toEqual({
      scope: { siteCode: 'acme', locale: 'en-US' },
      innerPath: '/products/cloud',
    });
    expect(parseRouteScope('/en-us/docs/intro')).toEqual({
      scope: { siteCode: null, locale: 'en-US' },
      innerPath: '/docs/intro',
    });
    expect(parseRouteScope('/products/cloud')).toEqual({
      scope: { siteCode: null, locale: null },
      innerPath: '/products/cloud',
    });

    expect(
      portalHref({ siteCode: 'acme', locale: 'en-US' }, '/products', { defaultLocale: 'zh-CN' }),
    ).toBe('/s/acme/en-US/products');
    expect(
      portalHref({ siteCode: 'acme', locale: 'en-US' }, '/products', {
        defaultLocale: 'zh-CN',
        overrideLocale: 'zh-CN',
      }),
    ).toBe('/s/acme/products');
    expect(portalHref({ siteCode: null, locale: 'en-US' }, 'https://example.com/docs')).toBe(
      'https://example.com/docs',
    );

    const zhRedirect = buildDefaultLocaleCanonicalRedirect(
      new URL('https://www.acme.com/zh-CN/products?page=2'),
      { siteCode: null, locale: 'zh-CN' },
      'zh-CN',
    );
    expect(zhRedirect).toBe('/products?page=2');

    const enSiteRedirect = buildDefaultLocaleCanonicalRedirect(
      new URL('https://www.acme.com/s/global/en-US?ref=nav'),
      { siteCode: 'global', locale: 'en-US' },
      'en-US',
    );
    expect(enSiteRedirect).toBe('/s/global?ref=nav');

    const nonDefault = buildDefaultLocaleCanonicalRedirect(
      new URL('https://www.acme.com/en-US/products'),
      { siteCode: null, locale: 'en-US' },
      'zh-CN',
    );
    expect(nonDefault).toBeNull();
  });
});
