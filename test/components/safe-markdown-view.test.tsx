// @vitest-environment happy-dom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SafeMarkdownView } from '~/components/SafeMarkdownView';
import { clearMarkdownCache, compileMarkdownToSafeHast, MAX_MARKDOWN_BYTES } from '~/lib/markdown.server';
import type { SafeHastRoot } from '~/lib/safe-hast';

/**
 * 接缝二（浏览器 DOM 交互段）：
 * 1. 验证端到端 Markdown 编译 -> <SafeMarkdownView> 对全部 XSS 与协议逃逸载荷的零漏网拦截；
 * 2. 验证客户端组件在直接接收恶意构造 SafeHastRoot 时的纵深二次校验；
 * 3. 验证标题锚点、外链安全属性、图片懒加载、宽表格滚动包装与代码块一键复制交互。
 *
 * @author Ateng
 * @since 2027-01-01
 */

afterEach(() => {
  clearMarkdownCache();
  vi.restoreAllMocks();
});

function assertZeroEventHandlerAttributes(root: HTMLElement): void {
  const allElements = root.querySelectorAll('*');
  for (const el of allElements) {
    for (const attr of Array.from(el.attributes)) {
      expect(attr.name.toLowerCase().startsWith('on')).toBe(false);
    }
  }
}

describe('<SafeMarkdownView> 安全渲染与交互闭环', () => {
  it('彻底拦截 script/img onerror/javascript:/data:/vbscript://svg/iframe/form/style 全部 XSS 载荷', async () => {
    const xssPayload = [
      '安全段落文本',
      '<script>window.__xss = 1;</script>',
      '<img src="x" onerror="window.__xss = 2" />',
      '[JS 链接](javascript:alert(1))',
      '[Data 链接](data:text/html,<script>alert(1)</script>)',
      '[VB 链接](vbscript:msgbox(1))',
      '[协议相对链接](//evil.com/phish)',
      '<svg onload="window.__xss = 3"><circle r="10" /></svg>',
      '<iframe src="https://evil.com/embed"></iframe>',
      '<form action="https://evil.com"><input type="text" name="pwd" /></form>',
      '<style>body { display: none; }</style>',
      '<div style="background:url(javascript:alert(1))" onclick="alert(1)">恶意容器</div>',
    ].join('\n\n');

    const compiled = await compileMarkdownToSafeHast(xssPayload);
    const { container } = render(<SafeMarkdownView ast={compiled.ast} />);

    expect(container.textContent).toContain('安全段落文本');
    expect(container.querySelectorAll('script, iframe, svg, style, form, input, object, embed, math')).toHaveLength(0);
    assertZeroEventHandlerAttributes(container);

    const anchors = Array.from(container.querySelectorAll('a'));
    for (const anchor of anchors) {
      const href = anchor.getAttribute('href') ?? '';
      expect(href).not.toMatch(/^(?:javascript:|data:|vbscript:|\/\/)/i);
    }
  });

  it('直接接收手工伪造的恶意 SafeHastRoot 时客户端二次校验依然零放行', () => {
    const craftedMaliciousAst: SafeHastRoot = {
      type: 'root',
      children: [
        {
          type: 'element',
          tagName: 'script',
          children: [{ type: 'text', value: 'alert(1)' }],
        },
        {
          type: 'element',
          tagName: 'iframe',
          properties: { src: 'https://evil.com' },
          children: [],
        },
        {
          type: 'element',
          tagName: 'svg',
          properties: { onload: 'alert(1)' },
          children: [],
        },
        {
          type: 'element',
          tagName: 'p',
          properties: {
            onclick: 'alert(1)',
            style: 'color: red; background: url(javascript:alert(1))',
          },
          children: [
            {
              type: 'element',
              tagName: 'a',
              properties: { href: 'javascript:alert(1)' },
              children: [{ type: 'text', value: '降级文本' }],
            },
            {
              type: 'element',
              tagName: 'a',
              properties: { href: '//evil.com/steal' },
              children: [{ type: 'text', value: '协议相对降级' }],
            },
            {
              type: 'element',
              tagName: 'img',
              properties: { src: 'data:image/svg+xml,<svg/>', alt: 'bad' },
              children: [],
            },
          ],
        },
      ],
    };

    const { container } = render(<SafeMarkdownView ast={craftedMaliciousAst} />);

    expect(container.querySelectorAll('script, iframe, svg, img, a')).toHaveLength(0);
    expect(container.textContent).toContain('降级文本');
    expect(container.textContent).toContain('协议相对降级');
    assertZeroEventHandlerAttributes(container);

    const paragraph = container.querySelector('p');
    expect(paragraph?.getAttribute('style')).toBeNull();
  });

  it('正确渲染标题锚点、外链 rel/target、图片懒加载、表格滚动包装与代码块一键复制', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const markdown = [
      '## 架构概览',
      '访问 [官网外链](https://example.com/docs)、[站内文档](/docs/intro) 与 [本节锚点](#架构概览)。',
      '![架构图](https://cdn.example.com/arch.png)',
      '| 模块 | 端口 |\n| :--- | :---: |\n| portal-web | 28004 |',
      '```ts\nconst port: number = 28004;\nexport { port };\n```',
    ].join('\n\n');

    const compiled = await compileMarkdownToSafeHast(markdown);
    const { container } = render(<SafeMarkdownView ast={compiled.ast} />);

    // 1. 标题锚点与 TOC 一致
    const heading = container.querySelector('h2#架构概览');
    expect(heading).not.toBeNull();
    expect(heading?.querySelector('a.portal-heading-anchor')?.getAttribute('href')).toBe('#架构概览');

    // 2. 外链与站内链接安全属性区分
    const externalLink = screen.getByRole('link', { name: '官网外链' });
    expect(externalLink).toHaveAttribute('target', '_blank');
    expect(externalLink).toHaveAttribute('rel', 'noopener noreferrer');

    const internalLink = screen.getByRole('link', { name: '站内文档' });
    expect(internalLink).not.toHaveAttribute('target');

    const hashLink = screen.getByRole('link', { name: '本节锚点' });
    expect(hashLink).not.toHaveAttribute('target');

    // 3. 图片懒加载与异步解码
    const image = screen.getByRole('img', { name: '架构图' });
    expect(image).toHaveAttribute('loading', 'lazy');
    expect(image).toHaveAttribute('decoding', 'async');

    // 4. 宽表格滚动容器
    expect(container.querySelector('.portal-table-scroll > table')).not.toBeNull();

    // 5. Shiki CSS 变量高亮与一键复制交互
    const codeWrapper = container.querySelector('.portal-code-block[data-code-lang="ts"]');
    expect(codeWrapper).not.toBeNull();
    const pre = codeWrapper?.querySelector('pre');
    expect(pre?.getAttribute('style')).toContain('--shiki-background');

    const copyButton = screen.getByRole('button', { name: '复制代码' });
    fireEvent.click(copyButton);

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('const port: number = 28004;\nexport { port };');
      expect(screen.getByRole('button', { name: '已复制' })).toHaveAttribute(
        'data-copy-state',
        'copied',
      );
    });
  });

  it('512KB 超限降级 AST 安全渲染为 status 提示块', async () => {
    const oversized = 'x'.repeat(MAX_MARKDOWN_BYTES + 64);
    const compiled = await compileMarkdownToSafeHast(oversized);

    render(<SafeMarkdownView ast={compiled.ast} />);

    const status = screen.getByRole('status');
    expect(status.textContent).toContain('512KB');
  });
});
