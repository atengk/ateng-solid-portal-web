import path from 'node:path';
import { createRequestHandler } from '@react-router/express';
import compression from 'compression';
import express, { type Express } from 'express';
import { RouterContextProvider, type ServerBuild } from 'react-router';
import type { ViteDevServer } from 'vite';
import { PortalThreeDimCache } from '../app/lib/cache.server';
import {
  cspNonceContext,
  portalCacheContext,
  runtimeConfigContext,
  trustedRequestMetaContext,
} from '../app/lib/context.server';
import type { PortalServerConfig } from './env';
import { resolveTrustedRequestMeta } from './host';
import { createScopedPortalProxyMiddleware } from './proxy';
import { applySecurityHeaders, generateCspNonce } from './security';

/**
 * 统一 Express 5 SSR 应用工厂：
 * 同时承接开发态（Vite middlewareMode）、生产运行态与进程内离线测试接缝，
 * 保障 /healthz、Scoped Portal Proxy、静态资源不可变缓存、每请求 cspNonce 安全头与三维缓存三态同源一致。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export interface CreatePortalAppOptions {
  /** 已解析的服务端运行期配置 */
  readonly config: PortalServerConfig;
  /** 开发态挂载的 Vite 中间件实例（与 serverBuild 二选一） */
  readonly viteDevServer?: ViteDevServer;
  /** 生产态或测试态注入的 React Router ServerBuild（支持懒加载函数） */
  readonly serverBuild?: ServerBuild | (() => Promise<ServerBuild>);
  /** 生产态客户端静态构建目录（默认 build/client） */
  readonly clientBuildDir?: string;
  /** 可选自定义三维缓存实例（默认按当前应用实例隔离创建） */
  readonly cache?: PortalThreeDimCache;
}

export function createPortalApp(options: CreatePortalAppOptions): Express {
  const { config, viteDevServer, serverBuild, clientBuildDir } = options;
  const cache =
    options.cache ??
    new PortalThreeDimCache({
      maxEntries: config.cacheMaxEntries,
      defaultTtlMs: config.cacheTtlMs,
    });
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(compression());

  // 1. 纯进程存活健康检查端点：绝不级联探测上游后端或数据库，防止后端短抖动触发容器重启雪崩
  app.get('/healthz', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).send('ok\n');
  });

  // 2. 每请求分配独立 CSPRNG cspNonce 并下发安全响应头
  app.use((_req, res, next) => {
    const nonce = generateCspNonce();
    res.locals.cspNonce = nonce;
    applySecurityHeaders(res, nonce, config.isProduction, config.cspImgOrigins);
    next();
  });

  // 3. 开发态先交由 Vite 中间件接管真实前端源码模块（避免 React Router /app/root.tsx 等被误拦为后端 /app/** API）；
  //    生产态零 Vite 挂载，严格由代理前置拦截非门户路径
  if (viteDevServer) {
    app.use(viteDevServer.middlewares);
  }

  // 4. 受控同源代理（Scoped Portal Proxy）：严格白名单转发并前置阻断 /admin/**、/app/**、/open/**
  app.use(createScopedPortalProxyMiddleware(config));

  // 5. 生产态静态资源托管：对带哈希 /assets 下发一年不可变强缓存且缺失直返 404
  if (!viteDevServer && clientBuildDir) {
    app.use(
      '/assets',
      express.static(path.join(clientBuildDir, 'assets'), {
        immutable: true,
        maxAge: '1y',
        fallthrough: false,
      }),
    );
    app.use(
      express.static(clientBuildDir, {
        maxAge: '1h',
        index: false,
      }),
    );
  }

  // 5. 挂载 React Router v8 SSR 统一请求处理器，经原生 RouterContextProvider 注入上下文
  const buildResolver: ServerBuild | (() => Promise<ServerBuild>) =
    serverBuild ??
    (viteDevServer
      ? () => viteDevServer.ssrLoadModule('virtual:react-router/server-build') as Promise<ServerBuild>
      : () => Promise.reject(new Error('Portal SSR ServerBuild 未配置')));

  app.all(
    '/{*splat}',
    createRequestHandler({
      build: buildResolver,
      mode: config.isProduction ? 'production' : 'development',
      getLoadContext: (req, res) => {
        const context = new RouterContextProvider();
        context.set(cspNonceContext, String(res.locals.cspNonce ?? ''));
        context.set(runtimeConfigContext, config);
        context.set(trustedRequestMetaContext, resolveTrustedRequestMeta(req));
        context.set(portalCacheContext, cache);
        return context;
      },
    }),
  );

  // 6. 兜底异常处理（含 /assets 缺失 404 与未捕获异常防堆栈泄漏）
  app.use(
    (
      err: { status?: number; statusCode?: number } | undefined,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      const status = err?.status ?? err?.statusCode ?? 500;
      res.setHeader('Cache-Control', 'private, no-store');
      res
        .status(status)
        .type('text/plain; charset=utf-8')
        .send(status === 404 ? 'Not Found' : 'Internal Server Error');
    },
  );

  return app;
}
