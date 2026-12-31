import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { ServerBuild } from 'react-router';
import type { ViteDevServer } from 'vite';
import { createPortalApp } from './app';
import { parseServerRuntimeConfig } from './env';

/**
 * 门户单入口启动程序：
 * 1. 开发态（tsx watch server/index.ts）动态挂载 Vite middlewareMode；
 * 2. 生产态（node build/server-entry.mjs --production）直接加载 build/server/index.js 与 build/client，零 devDependencies；
 * 3. 注册 SIGTERM / SIGINT 优雅停机，适配本地开发、solid.sh 与 Docker 容器信号治理。
 *
 * @author Ateng
 * @since 2027-01-01
 */

async function startServer(): Promise<void> {
  const config = parseServerRuntimeConfig(process.argv.slice(2), process.env);
  const currentDir = path.dirname(fileURLToPath(import.meta.url));

  let viteDevServer: ViteDevServer | undefined;
  let serverBuild: ServerBuild | undefined;
  let clientBuildDir: string | undefined;

  if (config.isProduction) {
    // 预编译产物位于 build/server-entry.mjs，同级目录即 build/server 与 build/client
    const buildRoot = path.basename(currentDir) === 'build' ? currentDir : path.resolve(currentDir, '..', 'build');
    clientBuildDir = path.join(buildRoot, 'client');
    const serverBuildEntry = pathToFileURL(path.join(buildRoot, 'server', 'index.js')).href;
    serverBuild = (await import(serverBuildEntry)) as ServerBuild;
  } else {
    const { createServer } = await import('vite');
    viteDevServer = await createServer({
      server: {
        middlewareMode: true,
      },
    });
  }

  const app = createPortalApp({
    config,
    viteDevServer,
    serverBuild,
    clientBuildDir,
  });

  const httpServer = app.listen(config.port, config.host, () => {
    const modeLabel = config.isProduction ? 'production' : 'development';
    console.info(
      `[portal-web] SSR server listening on http://${config.host}:${config.port} (mode=${modeLabel}, upstream=${config.apiUpstream})`,
    );
  });

  let shuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.info(`[portal-web] received ${signal}, shutting down gracefully...`);
    httpServer.close(async () => {
      try {
        await viteDevServer?.close();
      } finally {
        process.exit(0);
      }
    });
    // 兜底防长连接阻塞容器退出
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

void startServer();
