import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import type { RouterContextProvider, ServerBuild } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { cspNonceContext } from '../../app/lib/context.server';
import { createPortalApp } from '../../server/app';
import { parseServerRuntimeConfig } from '../../server/env';

/**
 * 接缝一（主接缝）首批进程内真实 Express 5 薄 Server 离线验证：
 * 验证环境变量优先级、/healthz 纯存活、每请求唯一 cspNonce 与安全响应头、
 * 生产静态 /assets/* 不可变强缓存与缺失 404 以及真实 SSR HTML 响应链。
 *
 * @author Ateng
 * @since 2027-01-01
 */

async function startEphemeralServer(app: ReturnType<typeof createPortalApp>): Promise<{
  server: Server;
  baseUrl: string;
}> {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const address = server.address() as AddressInfo;
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${address.port}`,
      });
    });
  });
}

async function closeServer(server: Server | undefined): Promise<void> {
  if (!server) return;
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

function createStubServerBuild(): ServerBuild {
  return {
    assets: {
      entry: { module: '/assets/entry.client.js', imports: [] },
      routes: {
        root: {
          id: 'root',
          path: '',
          module: '/assets/root.js',
          hasAction: false,
          hasLoader: true,
          hasClientAction: false,
          hasClientLoader: false,
          hasClientMiddleware: false,
          hasErrorBoundary: false,
          imports: [],
          css: [],
        },
      },
      url: '/assets/manifest.js',
      version: 'test-1',
    },
    assetsBuildDirectory: 'build/client',
    basename: '/',
    entry: {
      module: {
        default(
          _request: Request,
          responseStatusCode: number,
          responseHeaders: Headers,
          _routerContext: unknown,
          loadContext: Readonly<RouterContextProvider>,
        ) {
          responseHeaders.set('Content-Type', 'text/html; charset=utf-8');
          const nonce = loadContext.get(cspNonceContext);
          return new Response(
            `<!doctype html><html lang="zh-CN"><head><meta name="color-scheme" content="light dark"></head><body><h1>Portal Test Shell</h1><script nonce="${nonce}"></script></body></html>`,
            { status: responseStatusCode, headers: responseHeaders },
          );
        },
      },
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
    routes: {
      root: {
        id: 'root',
        path: '',
        module: {
          default: () => null,
          loader: ({ context }: { context: Readonly<RouterContextProvider> }) => ({
            cspNonce: context.get(cspNonceContext),
          }),
        },
      },
    },
    ssr: true,
    routeDiscovery: { mode: 'lazy', manifestPath: '/__manifest' },
    allowedActionOrigins: false,
  } as unknown as ServerBuild;
}

describe('Portal Express 5 薄 Server 底盘（接缝一）', () => {
  const activeServers: Server[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (activeServers.length > 0) {
      await closeServer(activeServers.pop());
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('按确定性优先级解析端口、上游基址与默认代理信任策略', () => {
    const defaults = parseServerRuntimeConfig([], {});
    expect(defaults.isProduction).toBe(false);
    expect(defaults.host).toBe('127.0.0.1');
    expect(defaults.port).toBe(28004);
    expect(defaults.apiUpstream).toBe('http://127.0.0.1:28100');
    expect(defaults.trustProxy).toBe('loopback');
    expect(defaults.cacheTtlMs).toBe(0);

    const prod = parseServerRuntimeConfig(['--production', '--port', '28014'], {
      PORT: '8080',
      VITE_PORT: '28004',
      API_UPSTREAM: 'http://server:28100/',
      PORTAL_TRUST_PROXY: '2',
    });
    expect(prod.isProduction).toBe(true);
    expect(prod.host).toBe('0.0.0.0');
    expect(prod.port).toBe(28014);
    expect(prod.apiUpstream).toBe('http://server:28100');
    expect(prod.trustProxy).toBe(2);
    expect(prod.cacheTtlMs).toBe(30_000);

    const fallbackUpstream = parseServerRuntimeConfig([], {
      PORTAL_API_UPSTREAM: 'http://gateway:28100/',
      VITE_PORT: '28099',
    });
    expect(fallbackUpstream.port).toBe(28099);
    expect(fallbackUpstream.apiUpstream).toBe('http://gateway:28100');

    // 无值 --host 紧跟 --port 时不得吞并后续参数，等价绑定 0.0.0.0；显式 HOST 优先于宿主机 HOSTNAME
    const bareHostFlag = parseServerRuntimeConfig(['--production', '--host', '--port', '28024'], {
      HOSTNAME: 'linux-build-host',
    });
    expect(bareHostFlag.host).toBe('0.0.0.0');
    expect(bareHostFlag.port).toBe(28024);

    const explicitHostEnv = parseServerRuntimeConfig(['--production'], {
      HOST: '127.0.0.1',
      HOSTNAME: 'linux-build-host',
    });
    expect(explicitHostEnv.host).toBe('127.0.0.1');

    const explicitHostCli = parseServerRuntimeConfig(['--host', '127.0.0.1', '-p', '28034'], {
      HOST: '0.0.0.0',
    });
    expect(explicitHostCli.host).toBe('127.0.0.1');
    expect(explicitHostCli.port).toBe(28034);
  });

  it('/healthz 返回纯存活 200 ok 且不依赖上游服务', async () => {
    const config = parseServerRuntimeConfig(['--production'], {
      API_UPSTREAM: 'http://127.0.0.1:1',
    });
    const app = createPortalApp({
      config,
      serverBuild: createStubServerBuild(),
    });
    const { server, baseUrl } = await startEphemeralServer(app);
    activeServers.push(server);

    const res = await fetch(`${baseUrl}/healthz`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ok\n');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-powered-by')).toBeNull();
  });

  it('每次 SSR 响应签发唯一 cspNonce、完整安全响应头并直出完整 HTML', async () => {
    const config = parseServerRuntimeConfig(['--production'], {});
    const app = createPortalApp({
      config,
      serverBuild: createStubServerBuild(),
    });
    const { server, baseUrl } = await startEphemeralServer(app);
    activeServers.push(server);

    const first = await fetch(`${baseUrl}/`);
    const firstHtml = await first.text();
    const second = await fetch(`${baseUrl}/`);
    const secondHtml = await second.text();

    expect(first.status).toBe(200);
    expect(first.headers.get('x-content-type-options')).toBe('nosniff');
    expect(first.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(first.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');

    const firstCsp = first.headers.get('content-security-policy') ?? '';
    const secondCsp = second.headers.get('content-security-policy') ?? '';
    const firstNonce = firstCsp.match(/'nonce-([^']+)'/)?.[1];
    const secondNonce = secondCsp.match(/'nonce-([^']+)'/)?.[1];

    expect(firstNonce).toBeTruthy();
    expect(secondNonce).toBeTruthy();
    expect(firstNonce).not.toBe(secondNonce);
    expect(firstCsp).toContain("object-src 'none'");
    expect(firstHtml).toContain('Portal Test Shell');
    expect(firstHtml).toContain(`nonce="${firstNonce}"`);
    expect(secondHtml).toContain(`nonce="${secondNonce}"`);
  });

  it('生产态静态 /assets/* 下发一年不可变强缓存，缺失静态资源直接返回 404 不穿透 SSR', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-web-assets-'));
    tempDirs.push(tmpRoot);
    const assetsDir = path.join(tmpRoot, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(assetsDir, 'app-abc123.js'), 'export const ok = true;\n', 'utf8');

    const config = parseServerRuntimeConfig(['--production'], {});
    const app = createPortalApp({
      config,
      serverBuild: createStubServerBuild(),
      clientBuildDir: tmpRoot,
    });
    const { server, baseUrl } = await startEphemeralServer(app);
    activeServers.push(server);

    const hit = await fetch(`${baseUrl}/assets/app-abc123.js`);
    expect(hit.status).toBe(200);
    expect(hit.headers.get('cache-control')).toContain('immutable');
    expect(hit.headers.get('cache-control')).toContain('max-age=31536000');

    const miss = await fetch(`${baseUrl}/assets/missing-chunk.js`);
    expect(miss.status).toBe(404);
    expect(miss.headers.get('cache-control')).toBe('private, no-store');
  });

  it('生产态按需追加 PORTAL_CSP_IMG_ORIGINS 精确来源并拦截非法注入项', async () => {
    const config = parseServerRuntimeConfig(['--production'], {
      PORTAL_CSP_IMG_ORIGINS:
        'http://103.236.89.156:39000/bucket, https://cdn.example.com, javascript:alert(1), http://bad.example.com;script-src *',
    });
    expect(config.cspImgOrigins).toEqual([
      'http://103.236.89.156:39000',
      'https://cdn.example.com',
    ]);

    const app = createPortalApp({
      config,
      serverBuild: createStubServerBuild(),
    });
    const { server, baseUrl } = await startEphemeralServer(app);
    activeServers.push(server);

    const res = await fetch(`${baseUrl}/`);
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("img-src 'self' data: https: http://103.236.89.156:39000 https://cdn.example.com");
    expect(csp).not.toContain('javascript:');
    expect(csp).not.toContain('bad.example.com');
  });
});
