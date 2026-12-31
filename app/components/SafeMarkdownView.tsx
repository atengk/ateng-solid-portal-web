import { clsx } from 'clsx';
import { Check, Copy } from 'lucide-react';
import { createElement, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  BANNED_HTML_TAG_NAMES,
  extractSafeHastText,
  isExternalHttpUrl,
  normalizeShikiLanguage,
  parseSafeShikiStyle,
  SAFE_HTML_TAG_NAMES,
  sanitizeClassTokens,
  sanitizeSafeUrl,
  SHIKI_STYLED_TAG_NAMES,
  VOID_HTML_TAG_NAMES,
  type SafeHastElement,
  type SafeHastNode,
  type SafeHastRoot,
} from '~/lib/safe-hast';

/**
 * 客户端纯 React 安全 Markdown 渲染组件（<SafeMarkdownView>）：
 * 1. 全仓零 dangerouslySetInnerHTML，零客户端 Markdown 解析器与 Shiki WASM 体积；
 * 2. 以纯 React.createElement 递归渲染 SafeHastRoot，并在客户端再次执行纵深白名单校验
 *    （拦截高危标签、事件处理器属性、非法 URL 协议与非 --shiki-* 内联样式）；
 * 3. 外链自动附加 target="_blank" rel="noopener noreferrer"，图片自动注入 loading="lazy"
 *    decoding="async"，宽表格外包横向滚动容器，代码块外包语言标识与一键复制交互栏。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export interface SafeMarkdownViewProps {
  /** 服务端 compileMarkdownToSafeHast() 产出的精简安全 AST */
  readonly ast: SafeHastRoot | null | undefined;
  /** 附加容器类名 */
  readonly className?: string;
  /** 代码块复制按钮默认文案（支持 ext-i18n 透传） */
  readonly copyLabel?: string;
  /** 代码块复制成功提示文案 */
  readonly copiedLabel?: string;
  /** 代码块复制失败提示文案 */
  readonly copyFailedLabel?: string;
}

interface CopyLabels {
  readonly copyLabel: string;
  readonly copiedLabel: string;
  readonly copyFailedLabel: string;
}

const DEFAULT_COPY_LABELS: CopyLabels = {
  copyLabel: '复制代码',
  copiedLabel: '已复制',
  copyFailedLabel: '复制失败',
};

const SAFE_ARIA_ROLES: ReadonlySet<string> = new Set(['status', 'note', 'region']);

const LANGUAGE_DISPLAY_LABELS: Readonly<Record<string, string>> = {
  plaintext: 'TEXT',
  bash: 'BASH',
  sh: 'SH',
  shell: 'SHELL',
  ts: 'TS',
  tsx: 'TSX',
  js: 'JS',
  jsx: 'JSX',
  json: 'JSON',
  yaml: 'YAML',
  yml: 'YML',
  java: 'JAVA',
  sql: 'SQL',
  xml: 'XML',
  html: 'HTML',
  css: 'CSS',
  dockerfile: 'DOCKERFILE',
  nginx: 'NGINX',
  markdown: 'MARKDOWN',
  diff: 'DIFF',
  http: 'HTTP',
};

function readStringProp(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readPositiveIntProp(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.trunc(value);
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number.parseInt(value.trim(), 10);
    return parsed > 0 ? parsed : undefined;
  }
  return undefined;
}

function resolveCodeBlockLanguage(preNode: SafeHastElement): string {
  const fromPre = readStringProp(preNode.properties?.dataLanguage);
  if (fromPre) {
    return normalizeShikiLanguage(fromPre);
  }
  for (const child of preNode.children) {
    if (child.type === 'element' && child.tagName.toLowerCase() === 'code') {
      const classes = sanitizeClassTokens(child.properties?.className ?? child.properties?.class);
      for (const token of classes) {
        if (token.toLowerCase().startsWith('language-')) {
          return normalizeShikiLanguage(token.slice('language-'.length));
        }
      }
    }
  }
  return 'plaintext';
}

// ---------------------------------------------------------------------------
// 代码块包装组件（语言标识 + 无障碍一键复制按钮 + 双态 CSS 变量高亮）
// ---------------------------------------------------------------------------

interface SafeCodeBlockProps {
  readonly node: SafeHastElement;
  readonly labels: CopyLabels;
}

function SafeCodeBlock({ node, labels }: SafeCodeBlockProps) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const language = resolveCodeBlockLanguage(node);
  const displayLanguage = LANGUAGE_DISPLAY_LABELS[language] ?? language.toUpperCase();
  const rawCodeText = extractSafeHastText(node.children);

  const safePreClasses = sanitizeClassTokens(node.properties?.className ?? node.properties?.class);
  const safePreStyle = parseSafeShikiStyle(node.properties?.style) as CSSProperties | undefined;

  const preProps: Record<string, unknown> = {
    className: clsx('portal-code-pre', safePreClasses),
    tabIndex: 0,
    'data-language': language,
  };
  if (safePreStyle) {
    preProps.style = safePreStyle;
  }

  const handleCopy = async () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(rawCodeText);
        setCopyState('copied');
      } else {
        setCopyState('failed');
      }
    } catch {
      setCopyState('failed');
    }

    timerRef.current = setTimeout(() => {
      setCopyState('idle');
      timerRef.current = null;
    }, 2000);
  };

  const buttonText =
    copyState === 'copied'
      ? labels.copiedLabel
      : copyState === 'failed'
        ? labels.copyFailedLabel
        : labels.copyLabel;

  const renderedChildren = node.children.map((child, idx) =>
    renderSafeHastNode(child, `pre-${idx}`, labels),
  );

  return (
    <div className="portal-code-block not-prose" data-code-lang={language}>
      <div className="portal-code-header">
        <span className="portal-code-lang">{displayLanguage}</span>
        <button
          type="button"
          className="portal-code-copy-btn"
          aria-label={buttonText}
          data-copy-state={copyState}
          onClick={handleCopy}
        >
          {copyState === 'copied' ? (
            <Check aria-hidden="true" className="h-3.5 w-3.5" />
          ) : (
            <Copy aria-hidden="true" className="h-3.5 w-3.5" />
          )}
          <span>{buttonText}</span>
        </button>
        <span className="sr-only" aria-live="polite">
          {copyState === 'copied'
            ? labels.copiedLabel
            : copyState === 'failed'
              ? labels.copyFailedLabel
              : ''}
        </span>
      </div>
      {createElement('pre', preProps, ...renderedChildren)}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 纯 React.createElement 递归安全渲染器（客户端二次纵深白名单校验）
// ---------------------------------------------------------------------------

function buildSafeReactProps(
  tagName: string,
  node: SafeHastElement,
  key: string,
): Record<string, unknown> | null {
  const rawProps = node.properties ?? {};
  const props: Record<string, unknown> = { key };

  // 通用安全属性（绝不透传任何 on*、dangerouslySetInnerHTML 或未知属性）
  const id = readStringProp(rawProps.id);
  if (id) {
    props.id = id;
  }

  const classes = sanitizeClassTokens(rawProps.className ?? rawProps.class);
  if (classes.length > 0) {
    props.className = classes.join(' ');
  }

  const title = readStringProp(rawProps.title);
  if (title) {
    props.title = title;
  }

  const lang = readStringProp(rawProps.lang);
  if (lang) {
    props.lang = lang;
  }

  const dir = readStringProp(rawProps.dir);
  if (dir === 'ltr' || dir === 'rtl' || dir === 'auto') {
    props.dir = dir;
  }

  const role = readStringProp(rawProps.role);
  if (role && SAFE_ARIA_ROLES.has(role)) {
    props.role = role;
  }

  // 链接纵深二次校验：仅放行安全协议，外链强制 target="_blank" + rel="noopener noreferrer"
  if (tagName === 'a') {
    const safeHref = sanitizeSafeUrl(rawProps.href, 'href');
    if (!safeHref) {
      return null;
    }
    props.href = safeHref;

    if (isExternalHttpUrl(safeHref)) {
      props.target = '_blank';
      props.rel = 'noopener noreferrer';
    }

    const hrefLang = readStringProp(rawProps.hrefLang);
    if (hrefLang) {
      props.hrefLang = hrefLang;
    }
    const ariaLabel = readStringProp(rawProps.ariaLabel ?? rawProps['aria-label']);
    if (ariaLabel) {
      props['aria-label'] = ariaLabel;
    }
    if (
      rawProps.ariaHidden === true ||
      rawProps.ariaHidden === 'true' ||
      rawProps['aria-hidden'] === 'true'
    ) {
      props['aria-hidden'] = true;
    }
    if (rawProps.tabIndex === -1 || rawProps.tabIndex === 0) {
      props.tabIndex = rawProps.tabIndex;
    }
  }

  // 图片纵深二次校验：仅放行安全 src，自动附加懒加载与异步解码
  if (tagName === 'img') {
    const safeSrc = sanitizeSafeUrl(rawProps.src, 'src');
    if (!safeSrc) {
      return null;
    }
    props.src = safeSrc;
    props.alt = typeof rawProps.alt === 'string' ? rawProps.alt : '';
    props.loading = 'lazy';
    props.decoding = 'async';

    const width = readPositiveIntProp(rawProps.width);
    if (width !== undefined) {
      props.width = width;
    }
    const height = readPositiveIntProp(rawProps.height);
    if (height !== undefined) {
      props.height = height;
    }
  }

  // 表格单元格属性
  if (tagName === 'th' || tagName === 'td') {
    const colSpan = readPositiveIntProp(rawProps.colSpan);
    if (colSpan !== undefined) {
      props.colSpan = colSpan;
    }
    const rowSpan = readPositiveIntProp(rawProps.rowSpan);
    if (rowSpan !== undefined) {
      props.rowSpan = rowSpan;
    }
    const align = readStringProp(rawProps.align)?.toLowerCase();
    if (align === 'left' || align === 'center' || align === 'right') {
      props.style = { textAlign: align } satisfies CSSProperties;
    }
    if (tagName === 'th') {
      const scope = readStringProp(rawProps.scope)?.toLowerCase();
      if (scope === 'col' || scope === 'row' || scope === 'colgroup' || scope === 'rowgroup') {
        props.scope = scope;
      }
    }
  }

  if (tagName === 'ol') {
    const start = readPositiveIntProp(rawProps.start);
    if (start !== undefined) {
      props.start = start;
    } else if (rawProps.start === 0) {
      props.start = 0;
    }
  }

  if (tagName === 'details' && rawProps.open === true) {
    props.open = true;
  }

  // Shiki 代码高亮内联样式纵深二次校验：仅允许 pre / code / span 且仅限 5 项受控排版属性
  if (SHIKI_STYLED_TAG_NAMES.has(tagName)) {
    const safeShikiStyle = parseSafeShikiStyle(rawProps.style);
    if (safeShikiStyle) {
      props.style = safeShikiStyle as CSSProperties;
    }
  }

  return props;
}

function renderSafeHastNode(node: SafeHastNode, key: string, labels: CopyLabels): ReactNode {
  if (node.type === 'text') {
    return node.value;
  }

  if (node.type !== 'element' || typeof node.tagName !== 'string') {
    return null;
  }

  const tagName = node.tagName.toLowerCase();
  if (BANNED_HTML_TAG_NAMES.has(tagName) || !SAFE_HTML_TAG_NAMES.has(tagName)) {
    return null;
  }

  if (tagName === 'pre') {
    return <SafeCodeBlock key={key} node={node} labels={labels} />;
  }

  const reactProps = buildSafeReactProps(tagName, node, key);
  if (!reactProps) {
    // 非法 href 的 <a> 降级为纯 <span> 保留文本，非法 src 的 <img> 彻底丢弃
    if (tagName === 'a') {
      const safeChildren = node.children.map((child, idx) =>
        renderSafeHastNode(child, `${key}-${idx}`, labels),
      );
      return createElement('span', { key }, ...safeChildren);
    }
    return null;
  }

  if (VOID_HTML_TAG_NAMES.has(tagName)) {
    return createElement(tagName, reactProps);
  }

  const children = node.children.map((child, idx) =>
    renderSafeHastNode(child, `${key}-${idx}`, labels),
  );

  if (tagName === 'table') {
    const { key: tableKey, ...tableProps } = reactProps;
    return (
      <div key={String(tableKey)} className="portal-table-scroll">
        {createElement('table', tableProps, ...children)}
      </div>
    );
  }

  return createElement(tagName, reactProps, ...children);
}

/**
 * 安全 Markdown 正文渲染容器。
 */
export function SafeMarkdownView({
  ast,
  className,
  copyLabel = DEFAULT_COPY_LABELS.copyLabel,
  copiedLabel = DEFAULT_COPY_LABELS.copiedLabel,
  copyFailedLabel = DEFAULT_COPY_LABELS.copyFailedLabel,
}: SafeMarkdownViewProps) {
  if (!ast || ast.type !== 'root' || !Array.isArray(ast.children) || ast.children.length === 0) {
    return null;
  }

  const labels: CopyLabels = {
    copyLabel,
    copiedLabel,
    copyFailedLabel,
  };

  return (
    <div className={clsx('portal-prose prose max-w-none', className)}>
      {ast.children.map((child, index) => renderSafeHastNode(child, `md-${index}`, labels))}
    </div>
  );
}
