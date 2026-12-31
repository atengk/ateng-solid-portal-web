/**
 * 将自定义 Express 5 SSR 服务入口预编译为独立纯 ESM 模块（build/server-entry.mjs），
 * 确保生产运行阶段经 pnpm deploy --prod 仅携带最小运行时依赖，零引入 tsx / TypeScript 等开发依赖。
 *
 * @author Ateng
 * @since 2027-01-01
 */
import fs from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const rootDir = fileURLToPath(new URL('..', import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));

// 将运行时外部依赖与 Node 内置模块排除在打包之外，由 pnpm deploy --prod 精简提供
const runtimeExternals = new Set([
  ...Object.keys(pkg.dependencies ?? {}),
  ...builtinModules,
  ...builtinModules.map((mod) => `node:${mod}`),
  'vite',
]);

function isExternal(id) {
  if (id.startsWith('.') || id.startsWith('/') || path.isAbsolute(id)) {
    return false;
  }
  if (runtimeExternals.has(id)) {
    return true;
  }
  for (const dep of runtimeExternals) {
    if (id.startsWith(`${dep}/`)) {
      return true;
    }
  }
  return false;
}

await build({
  root: rootDir,
  configFile: false,
  logLevel: 'info',
  ssr: {
    target: 'node',
  },
  build: {
    ssr: path.join(rootDir, 'server', 'index.ts'),
    outDir: path.join(rootDir, 'build'),
    emptyOutDir: false,
    target: 'node22',
    minify: false,
    sourcemap: false,
    rollupOptions: {
      external: isExternal,
      output: {
        format: 'esm',
        entryFileNames: 'server-entry.mjs',
      },
    },
  },
});
