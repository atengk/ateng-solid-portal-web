import type { Config } from '@react-router/dev/config';

/**
 * React Router v8 Framework Mode 配置：
 * 开启纯动态 SSR，同时作为脚手架白标脱壳识别 single-portal-web 的正交指纹文件。
 *
 * @author Ateng
 * @since 2027-01-01
 */
export default {
  ssr: true,
  appDirectory: 'app',
  buildDirectory: 'build',
} satisfies Config;
