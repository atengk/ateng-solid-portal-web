import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/**
 * 接缝三：ESLint 10 四条硬禁令违例自检。
 * 确保 @atengk/*、radix-ui、dangerouslySetInnerHTML 与客户端导入 *.server 均触发静态报错。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

async function lintSnippet(relativeFilePath: string, code: string) {
  const eslint = new ESLint({ cwd: repoRoot });
  const [result] = await eslint.lintText(code, {
    filePath: path.join(repoRoot, relativeFilePath),
  });
  return result?.messages ?? [];
}

describe('ESLint 四条安全与生态硬禁令', () => {
  it('拦截导入 @atengk/* Vue 生态底座包', async () => {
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
});
