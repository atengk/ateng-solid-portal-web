import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * ESLint 10 严格边界与安全守卫配置（四条硬禁令）：
 * 1. 全局禁入 Vue 生态底座包 @atengk/*；
 * 2. 全局禁入 radix-ui / @radix-ui/*（唯一无头原语锁定 @base-ui/react）；
 * 3. 全仓零例外禁绝 dangerouslySetInnerHTML；
 * 4. 严禁客户端代码导入 *.server 或 server/** 服务端专用模块；
 * 5. 显式排除构建输出目录、框架生成目录与根仓同步的单仓脱壳工具 scripts/customize/**。
 *
 * @author Ateng
 * @since 2027-01-01
 */
const GLOBAL_BANNED_IMPORT_PATHS = [
  {
    name: 'motion/react',
    importNames: ['motion'],
    message:
      '严禁全站引入全量 motion.*，请仅使用 LazyMotion(domAnimation, strict) + m.* 以守住首屏性能预算。',
  },
  {
    name: 'framer-motion',
    message: '请统一从 motion/react 按需引入 LazyMotion / MotionConfig / m，禁止引入 framer-motion。',
  },
];

const GLOBAL_BANNED_IMPORT_PATTERNS = [
  {
    group: ['@atengk/*'],
    message: 'ateng-solid-portal-web 依据 ADR-0016 永久不引入 Vue 生态 ateng-ui (@atengk/*)。',
  },
  {
    group: ['radix-ui', '@radix-ui/*'],
    message: 'UI 无头原语唯一锁定 @base-ui/react，严禁混用 radix-ui。',
  },
];

const CLIENT_BANNED_IMPORT_PATTERNS = [
  ...GLOBAL_BANNED_IMPORT_PATTERNS,
  {
    group: ['**/*.server', '**/*.server.*', '*.server', '*.server.*', '**/server/**', 'server/**'],
    message: '严禁客户端代码导入 *.server 或 server/** 服务端专用模块。',
  },
];

export default tseslint.config(
  {
    ignores: [
      'build/**',
      'dist/**',
      '.react-router/**',
      'coverage/**',
      'node_modules/**',
      'scripts/customize/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2023,
      globals: {
        ...globals.browser,
        ...globals.node,
        ...globals.es2023,
      },
    },
    plugins: {
      'react-hooks': reactHooks,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: '全仓零例外严禁使用 dangerouslySetInnerHTML，正文内容必须经由 Safe Content Pipeline 安全渲染。',
        },
      ],
      'no-restricted-imports': [
        'error',
        {
          paths: GLOBAL_BANNED_IMPORT_PATHS,
          patterns: CLIENT_BANNED_IMPORT_PATTERNS,
        },
      ],
    },
  },
  {
    files: [
      'server/**/*.{ts,tsx}',
      '**/*.server.{ts,tsx}',
      'app/routes/**/*.{ts,tsx}',
      'app/root.tsx',
      'test/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: GLOBAL_BANNED_IMPORT_PATHS,
          patterns: GLOBAL_BANNED_IMPORT_PATTERNS,
        },
      ],
    },
  },
  {
    files: ['scripts/**/*.{js,mjs}'],
    languageOptions: {
      ecmaVersion: 2023,
      globals: {
        ...globals.node,
      },
    },
  },
);
