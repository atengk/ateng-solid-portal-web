import { afterEach, describe, expect, it } from 'vitest';
import {
  clearMarkdownCache,
  compileMarkdownToSafeHast,
  getMarkdownCacheStats,
  MarkdownAstCache,
  MAX_MARKDOWN_BYTES,
} from '~/lib/markdown.server';
import {
  parseSafeShikiStyle,
  PORTAL_SHIKI_LANGUAGES,
  sanitizeSafeUrl,
  type SafeHastElement,
  type SafeHastNode,
} from '~/lib/safe-hast';

/**
 * 接缝二（服务端段）：Safe Content Pipeline 编译、护栏、20 语言 Shiki 高亮、TOC 提取与 LRU 缓存测试。
 *
 * @author Ateng
 * @since 2027-01-01
 */

function collectElements(nodes: readonly SafeHastNode[]): SafeHastElement[] {
  const elements: SafeHastElement[] = [];
  for (const node of nodes) {
    if (node.type === 'element') {
      elements.push(node);
      elements.push(...collectElements(node.children));
    }
  }
  return elements;
}

afterEach(() => {
  clearMarkdownCache();
});

describe('SafeHast 底层 URL 与 Shiki 样式纵深策略', () => {
  it('仅放行白名单 URL 协议与站内相对路径，拦截 // 与控制字符绕过', () => {
    expect(sanitizeSafeUrl('https://solid.ateng.io/docs', 'href')).toBe(
      'https://solid.ateng.io/docs',
    );
    expect(sanitizeSafeUrl('http://example.com', 'href')).toBe('http://example.com');
    expect(sanitizeSafeUrl('mailto:hi@example.com', 'href')).toBe('mailto:hi@example.com');
    expect(sanitizeSafeUrl('tel:+8613800138000', 'href')).toBe('tel:+8613800138000');
    expect(sanitizeSafeUrl('/docs/quick-start', 'href')).toBe('/docs/quick-start');
    expect(sanitizeSafeUrl('#getting-started', 'href')).toBe('#getting-started');

    expect(sanitizeSafeUrl('javascript:alert(1)', 'href')).toBeNull();
    expect(sanitizeSafeUrl('  \tjava\x00script:alert(1)', 'href')).toBeNull();
    expect(sanitizeSafeUrl('data:text/html,<script>alert(1)</script>', 'href')).toBeNull();
    expect(sanitizeSafeUrl('vbscript:msgbox(1)', 'href')).toBeNull();
    expect(sanitizeSafeUrl('//evil.com/phish', 'href')).toBeNull();
    expect(sanitizeSafeUrl('/\\evil.com/phish', 'href')).toBeNull();
    expect(sanitizeSafeUrl('\\evil.com', 'href')).toBeNull();

    // img src 仅允许 /... 与 http/https，不允许 mailto/tel/#anchor/data/javascript
    expect(sanitizeSafeUrl('/storage/local/download?id=1', 'src')).toBe(
      '/storage/local/download?id=1',
    );
    expect(sanitizeSafeUrl('https://cdn.example.com/banner.png', 'src')).toBe(
      'https://cdn.example.com/banner.png',
    );
    expect(sanitizeSafeUrl('data:image/svg+xml,<svg onload=alert(1)>', 'src')).toBeNull();
    expect(sanitizeSafeUrl('mailto:a@b.com', 'src')).toBeNull();
    expect(sanitizeSafeUrl('#anchor', 'src')).toBeNull();
    expect(sanitizeSafeUrl('//cdn.evil.com/x.png', 'src')).toBeNull();
  });

  it('仅放行指向 --shiki-* CSS 变量或安全字形关键字的 5 项样式属性', () => {
    expect(
      parseSafeShikiStyle(
        'background-color:var(--shiki-background);color:var(--shiki-token-keyword);font-style:italic;font-weight:bold;text-decoration:underline',
      ),
    ).toEqual({
      backgroundColor: 'var(--shiki-background)',
      color: 'var(--shiki-token-keyword)',
      fontStyle: 'italic',
      fontWeight: 'bold',
      textDecoration: 'underline',
    });

    expect(
      parseSafeShikiStyle(
        'color: red; background: url(javascript:alert(1)); position: fixed; z-index: 9999',
      ),
    ).toBeUndefined();

    expect(
      parseSafeShikiStyle('color: var(--shiki-token-string); background-image: url(https://evil)'),
    ).toEqual({
      color: 'var(--shiki-token-string)',
    });
  });
});

describe('服务端 Safe Content Pipeline（compileMarkdownToSafeHast）', () => {
  it('超过 512KB 字节上限时触发容量护栏安全降级且不抛出异常', async () => {
    const oversized = `${'# Oversized\n\n'}${'a'.repeat(MAX_MARKDOWN_BYTES + 128)}`;
    const result = await compileMarkdownToSafeHast(oversized);

    expect(result.truncated).toBe(true);
    expect(result.toc).toEqual([]);
    expect(result.ast.type).toBe('root');
    expect(result.ast.children.length).toBe(1);
    const first = result.ast.children[0];
    expect(first?.type).toBe('element');
    if (first?.type === 'element') {
      expect(first.properties?.role).toBe('status');
    }
  });

  it('支持全部 20 门白名单语言基于 --shiki-* 变量高亮，未知语言静默降级 plaintext', async () => {
    const sampleSnippets: Record<(typeof PORTAL_SHIKI_LANGUAGES)[number], string> = {
      bash: 'echo "hello"',
      sh: 'ls -la',
      shell: 'export PORT=28004',
      ts: 'const version: number = 8;',
      tsx: 'export const Badge = () => <span>ok</span>;',
      js: 'const ready = true;',
      jsx: 'const el = <div />;',
      json: '{"name": "solid"}',
      yaml: 'port: 28004',
      yml: 'enabled: true',
      java: 'public class Portal {}',
      sql: 'SELECT id FROM portal_site;',
      xml: '<root><item /></root>',
      html: '<section>Portal</section>',
      css: '.portal { color: inherit; }',
      dockerfile: 'FROM node:22-alpine',
      nginx: 'server { listen 80; }',
      markdown: '# Heading',
      diff: '+ added line\n- removed line',
      http: 'GET /healthz HTTP/1.1',
    };

    const blocks = PORTAL_SHIKI_LANGUAGES.map(
      (lang) => `\`\`\`${lang}\n${sampleSnippets[lang]}\n\`\`\``,
    );
    blocks.push('```nonexistent-lang-xyz\nunknown language fallback\n```');
    blocks.push('```\nno lang fence\n```');

    const compiled = await compileMarkdownToSafeHast(blocks.join('\n\n'));
    expect(compiled.truncated).toBe(false);

    const elements = collectElements(compiled.ast.children);
    const pres = elements.filter((el) => el.tagName === 'pre');
    expect(pres.length).toBe(PORTAL_SHIKI_LANGUAGES.length + 2);

    for (let idx = 0; idx < PORTAL_SHIKI_LANGUAGES.length; idx += 1) {
      const pre = pres[idx];
      expect(pre?.properties?.dataLanguage).toBe(PORTAL_SHIKI_LANGUAGES[idx]);
      expect(String(pre?.properties?.style ?? '')).toContain('var(--shiki-background)');
    }

    // 未知语言与无标注语言均安全回落为 plaintext
    expect(pres[PORTAL_SHIKI_LANGUAGES.length]?.properties?.dataLanguage).toBe('plaintext');
    expect(pres[PORTAL_SHIKI_LANGUAGES.length + 1]?.properties?.dataLanguage).toBe('plaintext');
  });

  it('提取 h2/h3/h4 目录大纲、剥离锚点符号并守卫 DOM Clobbering 保留 ID', async () => {
    const markdown = [
      '# 一级标题不入目录',
      '## 快速开始',
      '### location',
      '#### 部署校验',
      '### 快速开始',
    ].join('\n\n');

    const result = await compileMarkdownToSafeHast(markdown);
    expect(result.toc).toEqual([
      { id: '快速开始', text: '快速开始', depth: 2 },
      { id: 'section-location', text: 'location', depth: 3 },
      { id: '部署校验', text: '部署校验', depth: 4 },
      { id: '快速开始-1', text: '快速开始', depth: 3 },
    ]);

    // 确认产物已剥离 position 且完全可 JSON 序列化
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('"position"');
    expect(JSON.parse(serialized)).toEqual(result);
  });

  it('命中 SHA-256 摘要缓存并在超过容量上限时按 LRU 淘汰', async () => {
    const docA = '## Cache Doc A\n\n```ts\nexport const a = 1;\n```';
    const first = await compileMarkdownToSafeHast(docA);
    const second = await compileMarkdownToSafeHast(docA);

    expect(second).toBe(first);
    expect(getMarkdownCacheStats().hits).toBe(1);
    expect(getMarkdownCacheStats().misses).toBe(1);

    const tinyCache = new MarkdownAstCache(2);
    const r1 = await compileMarkdownToSafeHast('## One', { cache: tinyCache });
    await compileMarkdownToSafeHast('## Two', { cache: tinyCache });
    // 访问 One 刷新活跃度，使 Two 成为最旧条目
    const r1Again = await compileMarkdownToSafeHast('## One', { cache: tinyCache });
    expect(r1Again).toBe(r1);
    await compileMarkdownToSafeHast('## Three', { cache: tinyCache });

    expect(tinyCache.getStats().size).toBe(2);
    expect(tinyCache.get(r1.contentHash)).toBe(r1);
  });
});
