import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Vitest 5 离线测试配置：
 * 1. 服务端与 Express 进程内测试使用 node 环境；
 * 2. 浏览器组件与交互测试通过文件顶部 @vitest-environment happy-dom 声明切换；
 * 3. 全程零真实后端、零数据库与零公网依赖。
 *
 * @author Ateng
 * @since 2027-01-01
 */
export default defineConfig({
  resolve: {
    alias: {
      '~': fileURLToPath(new URL('./app', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    globals: true,
    testTimeout: 20_000,
    setupFiles: ['./test/setup.ts'],
    include: ['test/**/*.test.{ts,tsx}'],
    clearMocks: true,
  },
});
