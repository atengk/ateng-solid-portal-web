import { fileURLToPath, URL } from 'node:url';
import { reactRouter } from '@react-router/dev/vite';
import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

/**
 * Vite 8 + React Router v8 SSR 构建与开发配置：
 * 由单一 Express 5 入口（server/index.ts）在开发态以 middlewareMode 挂载，
 * 避免开发态与生产态在 /healthz、Scoped Portal Proxy 与安全响应头上发生行为漂移。
 *
 * @author Ateng
 * @since 2027-01-01
 */
export default defineConfig({
  plugins: [
    tailwindcss(),
    reactRouter(),
    babel({
      plugins: [['babel-plugin-react-compiler', {}]],
    }),
  ],
  resolve: {
    alias: {
      '~': fileURLToPath(new URL('./app', import.meta.url)),
    },
  },
  server: {
    port: 28004,
    strictPort: true,
    host: '127.0.0.1',
  },
});
