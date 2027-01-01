import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/**
 * 接缝三：ESLint 10 五条安全与生态硬禁令自检 + 全仓源码静态扫描守卫。
 * 1. 确保 @atengk/*、radix-ui、dangerouslySetInnerHTML、客户端导入 *.server 与全量 motion.* 均触发静态报错；
 * 2. 静态扫描 app/ 与 server/ 全仓源码，确认 root.tsx 启用 LazyMotion(domAnimation, strict) 且零违例残留。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

function collectSourceFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(fullPath));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

async function lintSnippet(relativeFilePath: string, code: string) {
  const eslint = new ESLint({ cwd: repoRoot });
  const [result] = await eslint.lintText(code, {
    filePath: path.join(repoRoot, relativeFilePath),
  });
  return result?.messages ?? [];
}

describe('ESLint 四条安全与生态硬禁令', () => {
  it('拦截导入 @atengk/* Vue 生态底座包', { timeout: 20_000 }, async () => {
    const messages = await lintSnippet(
      'app/components/sample.tsx',
      "import { http } from '@atengk/core';\nexport const x = http;\n",
    );
    expect(messages.some((m) => m.ruleId === 'no-restricted-imports' && m.severity === 2)).toBe(true);
  });

  it('拦截导入 radix-ui / @radix-ui/*', async () => {
    const messages = await lintSnippet(
      'app/components/sample.tsx',
      "import * as Dialog from '@radix-ui/react-dialog';\nexport const x = Dialog;\n",
    );
    expect(messages.some((m) => m.ruleId === 'no-restricted-imports' && m.severity === 2)).toBe(true);
  });

  it('全仓零例外拦截 dangerouslySetInnerHTML', async () => {
    const messages = await lintSnippet(
      'app/components/sample.tsx',
      'export function Demo() { return <div dangerouslySetInnerHTML={{ __html: "<b>x</b>" }} />; }\n',
    );
    expect(messages.some((m) => m.ruleId === 'no-restricted-syntax' && m.severity === 2)).toBe(true);
  });

  it('拦截客户端组件导入 *.server 模块，同时放行服务端模块导入 *.server', async () => {
    const clientMessages = await lintSnippet(
      'app/components/sample.tsx',
      "import { resolveHost } from '~/lib/host.server';\nexport const x = resolveHost;\n",
    );
    expect(clientMessages.some((m) => m.ruleId === 'no-restricted-imports' && m.severity === 2)).toBe(true);

    const serverMessages = await lintSnippet(
      'app/lib/caller.server.ts',
      "import { resolveHost } from './host.server';\nexport const x = resolveHost;\n",
    );
    expect(serverMessages.some((m) => m.ruleId === 'no-restricted-imports')).toBe(false);
  });

  it('拦截导入全量 motion.*，放行 LazyMotion + domAnimation + m 按需引入', async () => {
    const bannedMessages = await lintSnippet(
      'app/components/sample.tsx',
      "import { motion } from 'motion/react';\nexport const Box = motion.div;\n",
    );
    expect(bannedMessages.some((m) => m.ruleId === 'no-restricted-imports' && m.severity === 2)).toBe(true);

    const allowedMessages = await lintSnippet(
      'app/components/sample.tsx',
      "import { domAnimation, LazyMotion, MotionConfig, m } from 'motion/react';\nexport const items = [domAnimation, LazyMotion, MotionConfig, m];\n",
    );
    expect(allowedMessages.some((m) => m.ruleId === 'no-restricted-imports')).toBe(false);
  });

  it('静态核验 app/ 与 server/ 全仓启用 LazyMotion strict 且零安全/生态禁令违例', () => {
    const rootSource = fs.readFileSync(path.join(repoRoot, 'app/root.tsx'), 'utf8');
    expect(rootSource).toContain('<MotionConfig reducedMotion="user">');
    expect(rootSource).toContain('<LazyMotion features={domAnimation} strict>');

    const homeBlocksSource = fs.readFileSync(
      path.join(repoRoot, 'app/components/PortalHomeBlocks.tsx'),
      'utf8',
    );
    // 首屏 Hero 严禁出现 initial={{ opacity: 0 }} 隐身阻塞
    expect(homeBlocksSource).not.toMatch(/initial=\{\{\s*opacity\s*:\s*0/);

    const sourceFiles = [
      ...collectSourceFiles(path.join(repoRoot, 'app')),
      ...collectSourceFiles(path.join(repoRoot, 'server')),
    ];
    expect(sourceFiles.length).toBeGreaterThan(20);

    for (const filePath of sourceFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      const relative = path.relative(repoRoot, filePath);
      // 匹配真实 JSX 属性或对象键名（避免误伤中文注释中的「零 dangerouslySetInnerHTML」说明）
      expect(content, `${relative} 不得使用 dangerouslySetInnerHTML`).not.toMatch(
        /dangerouslySetInnerHTML\s*[:=]/,
      );
      expect(content, `${relative} 不得导入 @atengk/*`).not.toMatch(/from\s+['"]@atengk\//);
      expect(content, `${relative} 不得导入 radix-ui`).not.toMatch(
        /from\s+['"](?:@radix-ui\/|radix-ui['"])/,
      );
      expect(content, `${relative} 不得导入 framer-motion`).not.toMatch(
        /from\s+['"]framer-motion['"]/,
      );
      expect(content, `${relative} 不得从 motion/react 导入全量 motion`).not.toMatch(
        /import\s*\{[^}]*\bmotion\b[^}]*\}\s*from\s*['"]motion\/react['"]/,
      );
    }
  });
});
