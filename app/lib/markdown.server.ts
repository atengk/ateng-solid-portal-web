import { createHash } from 'node:crypto';
import rehypeShikiFromHighlighter from '@shikijs/rehype/core';
import rehypeAutolinkHeadings, {
  type Options as RehypeAutolinkOptions,
} from 'rehype-autolink-headings';
import rehypeSanitize, {
  defaultSchema,
  type Options as RehypeSanitizeOptions,
} from 'rehype-sanitize';
import rehypeSlug from 'rehype-slug';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { createCssVariablesTheme, createHighlighter, type Highlighter } from 'shiki';
import { unified } from 'unified';
import {
  BANNED_HTML_TAG_NAMES,
  normalizeShikiLanguage,
  parseSafeShikiStyle,
  PORTAL_SHIKI_LANGUAGES,
  SAFE_HTML_TAG_NAMES,
  sanitizeClassTokens,
  sanitizeSafeUrl,
  serializeSafeShikiStyle,
  SHIKI_STYLED_TAG_NAMES,
  VOID_HTML_TAG_NAMES,
  type CompiledMarkdownResult,
  type MarkdownTocItem,
  type SafeHastElement,
  type SafeHastNode,
  type SafeHastPropertyValue,
  type SafeHastRoot,
} from './safe-hast';

/**
 * 服务端独占安全内容渲染管线（Safe Content Pipeline）：
 * 1. 入口强制实施 512KB 字节容量护栏，超限直接返回安全纯文本提示节点而不进入 AST/Shiki；
 * 2. 严格按序执行 remark-parse -> remark-gfm -> remark-rehype(allowDangerousHtml: false)
 *    -> rehype-slug -> rehype-autolink-headings -> rehype-sanitize 严格白名单清洗；
 * 3. 对标题 ID 执行 DOM Clobbering 守卫并提取 h2/h3/h4 TOC 目录大纲；
 * 4. 归一化 20 门白名单代码块语言（未知语言静默降级 plaintext），交由进程级单例懒加载的
 *    CSS Variables 双主题 Shiki 执行服务端高亮；
 * 5. 裁剪源码位置信息与注释节点，二次校验所有标签、协议与 Shiki 样式后产出精简 SafeHastRoot，
 *    并按正文 SHA-256 摘要维护上限 256 篇的进程内 LRU + Single-Flight 缓存。
 *
 * @author Ateng
 * @since 2027-01-01
 */

// ---------------------------------------------------------------------------
// 1. 核心常量与内部 HAST 结构定义（避免直接依赖 pnpm 严隔离传递包 hast）
// ---------------------------------------------------------------------------

/** 单篇 Markdown 正文最大允许编译字节数（512KB，与后端上限对齐） */
export const MAX_MARKDOWN_BYTES = 512 * 1024;

/** 服务端 SHA-256 摘要 LRU 缓存默认容量 */
export const MAX_MARKDOWN_CACHE_ENTRIES = 256;

/** Shiki CSS Variables 主题名 */
export const PORTAL_SHIKI_THEME_NAME = 'portal-css-vars';

const DEFAULT_TRUNCATED_MESSAGE = '正文内容超过 512KB 安全渲染上限，已自动降级为提示信息。';
const HEADING_ANCHOR_CLASS = 'portal-heading-anchor';

/** 易引发浏览器全局对象 DOM Clobbering 的保留标识符 */
const RESERVED_DOM_CLOBBER_IDS: ReadonlySet<string> = new Set([
  'window',
  'document',
  'location',
  'top',
  'self',
  'parent',
  'frames',
  'history',
  'navigator',
  'screen',
  'body',
  'head',
  'forms',
  'images',
  'links',
  'scripts',
  'constructor',
  'prototype',
  '__proto__',
  'tostring',
  'valueof',
]);

interface RawHastNode {
  type: string;
  value?: unknown;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: RawHastNode[];
}

interface RawHastElement extends RawHastNode {
  type: 'element';
  tagName: string;
  properties?: Record<string, unknown>;
  children?: RawHastNode[];
}

interface RawHastRoot extends RawHastNode {
  type: 'root';
  children: RawHastNode[];
}

function isRawElement(node: RawHastNode | undefined): node is RawHastElement {
  return Boolean(node && node.type === 'element' && typeof node.tagName === 'string');
}

// ---------------------------------------------------------------------------
// 2. 严格 rehype-sanitize 白名单 Schema（基于 defaultSchema 进一步收紧）
// ---------------------------------------------------------------------------

const ALLOWED_SANITIZE_TAGS: string[] = (defaultSchema.tagNames ?? []).filter(
  (tag) => SAFE_HTML_TAG_NAMES.has(tag) && !BANNED_HTML_TAG_NAMES.has(tag),
);

/**
 * 门户内容前置清洗 Schema：
 * - 显式剔除 script/iframe/object/embed/form/input/svg/math/style/link/meta 等全部高危标签；
 * - 协议仅放行 http/https/mailto/tel（href）与 http/https（src），// 与危险协议后续再作双层拦截；
 * - 仅放行必要的排版与锚点属性，零事件处理器、零内联 style（Shiki 样式在清洗之后受控生成）。
 */
export const PORTAL_SANITIZE_SCHEMA: RehypeSanitizeOptions = {
  ...defaultSchema,
  clobberPrefix: '',
  strip: [...BANNED_HTML_TAG_NAMES],
  tagNames: ALLOWED_SANITIZE_TAGS,
  protocols: {
    href: ['http', 'https', 'mailto', 'tel'],
    src: ['http', 'https'],
  },
  attributes: {
    '*': ['id', 'title', 'lang', 'dir'],
    a: [
      'href',
      'title',
      'hrefLang',
      'ariaLabel',
      'ariaHidden',
      'tabIndex',
      ['className', HEADING_ANCHOR_CLASS, 'data-footnote-backref'],
      'dataFootnoteRef',
      'dataFootnoteBackref',
    ],
    code: [['className', /^language-[a-z0-9-]+$/i]],
    img: ['src', 'alt', 'title', 'width', 'height'],
    th: ['align', 'colSpan', 'rowSpan', 'scope'],
    td: ['align', 'colSpan', 'rowSpan'],
    ol: ['start'],
    details: ['open'],
    section: [['className', 'footnotes'], 'dataFootnotes'],
    h2: [['className', 'sr-only']],
  },
};

// ---------------------------------------------------------------------------
// 3. 进程级单例懒加载 Shiki 高亮器（20 门语言 + CSS Variables 双主题）
// ---------------------------------------------------------------------------

const SHIKI_SINGLETON_SYMBOL = Symbol.for('ateng.solid.portal.shikiHighlighterPromise');

type GlobalWithShiki = typeof globalThis & {
  [SHIKI_SINGLETON_SYMBOL]?: Promise<Highlighter>;
};

const PORTAL_SHIKI_CSS_THEME = createCssVariablesTheme({
  name: PORTAL_SHIKI_THEME_NAME,
  variablePrefix: '--shiki-',
  variableDefaults: {},
  fontStyle: true,
});

/**
 * 懒加载进程级单例 Shiki 高亮器：
 * - 通过 Symbol.for 锚定于 globalThis，防止 Vite 开发态 HMR 重复初始化 WASM 实例；
 * - 仅加载 20 门企业高频语言白名单，其余语言在 HAST 预处理阶段已归一化为 plaintext。
 */
export async function getPortalShikiHighlighter(): Promise<Highlighter> {
  const host = globalThis as GlobalWithShiki;
  if (!host[SHIKI_SINGLETON_SYMBOL]) {
    host[SHIKI_SINGLETON_SYMBOL] = createHighlighter({
      themes: [PORTAL_SHIKI_CSS_THEME],
      langs: [...PORTAL_SHIKI_LANGUAGES],
    }).catch((err: unknown) => {
      delete host[SHIKI_SINGLETON_SYMBOL];
      throw err;
    });
  }
  return host[SHIKI_SINGLETON_SYMBOL];
}

// ---------------------------------------------------------------------------
// 4. SHA-256 摘要 LRU 缓存（默认上限 256 篇 + Single-Flight 并发合并）
// ---------------------------------------------------------------------------

export interface MarkdownCacheStats {
  readonly size: number;
  readonly maxEntries: number;
  readonly hits: number;
  readonly misses: number;
}

export class MarkdownAstCache {
  private readonly maxEntries: number;
  private readonly store = new Map<string, CompiledMarkdownResult>();
  private readonly inFlight = new Map<string, Promise<CompiledMarkdownResult>>();
  private hits = 0;
  private misses = 0;

  constructor(maxEntries = MAX_MARKDOWN_CACHE_ENTRIES) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  get(key: string): CompiledMarkdownResult | undefined {
    const existing = this.store.get(key);
    if (!existing) {
      return undefined;
    }
    // 刷新 LRU 活跃序
    this.store.delete(key);
    this.store.set(key, existing);
    this.hits += 1;
    return existing;
  }

  set(key: string, value: CompiledMarkdownResult): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, value);
  }

  async getOrCompile(
    key: string,
    compiler: () => Promise<CompiledMarkdownResult>,
  ): Promise<CompiledMarkdownResult> {
    const cached = this.get(key);
    if (cached) {
      return cached;
    }

    const pending = this.inFlight.get(key);
    if (pending) {
      this.hits += 1;
      return pending;
    }

    this.misses += 1;
    const promise = compiler()
      .then((compiled) => {
        this.set(key, compiled);
        return compiled;
      })
      .finally(() => {
        this.inFlight.delete(key);
      });

    this.inFlight.set(key, promise);
    return promise;
  }

  getStats(): MarkdownCacheStats {
    return {
      size: this.store.size,
      maxEntries: this.maxEntries,
      hits: this.hits,
      misses: this.misses,
    };
  }

  clear(): void {
    this.store.clear();
    this.inFlight.clear();
    this.hits = 0;
    this.misses = 0;
  }
}

const defaultMarkdownCache = new MarkdownAstCache(MAX_MARKDOWN_CACHE_ENTRIES);

export function getMarkdownCacheStats(): MarkdownCacheStats {
  return defaultMarkdownCache.getStats();
}

export function clearMarkdownCache(): void {
  defaultMarkdownCache.clear();
}

// ---------------------------------------------------------------------------
// 5. HAST 预处理（DOM Clobbering 守卫、TOC 提取、代码语言归一化）
// ---------------------------------------------------------------------------

function extractHeadingTextWithoutAnchor(node: RawHastNode): string {
  if (node.type === 'text' && typeof node.value === 'string') {
    return node.value;
  }
  if (!isRawElement(node)) {
    return '';
  }
  const classes = sanitizeClassTokens(node.properties?.className ?? node.properties?.class);
  if (node.tagName === 'a' && classes.includes(HEADING_ANCHOR_CLASS)) {
    return '';
  }
  if (!node.children || node.children.length === 0) {
    return '';
  }
  return node.children.map((child) => extractHeadingTextWithoutAnchor(child)).join('');
}

function getHeadingDepth(tagName: string): 2 | 3 | 4 | null {
  if (tagName === 'h2') {
    return 2;
  }
  if (tagName === 'h3') {
    return 3;
  }
  if (tagName === 'h4') {
    return 4;
  }
  return null;
}

function ensureSafeUniqueId(rawId: string, usedIds: Set<string>): string {
  let candidate = rawId.trim();
  if (!candidate) {
    return '';
  }
  if (RESERVED_DOM_CLOBBER_IDS.has(candidate.toLowerCase())) {
    candidate = `section-${candidate}`;
  }
  if (!usedIds.has(candidate)) {
    usedIds.add(candidate);
    return candidate;
  }
  let suffix = 1;
  while (usedIds.has(`${candidate}-${suffix}`)) {
    suffix += 1;
  }
  const unique = `${candidate}-${suffix}`;
  usedIds.add(unique);
  return unique;
}

function extractLanguageFromCodeElement(codeEl: RawHastElement): string {
  const classes = sanitizeClassTokens(codeEl.properties?.className ?? codeEl.properties?.class);
  for (const token of classes) {
    if (token.toLowerCase().startsWith('language-')) {
      return normalizeShikiLanguage(token.slice('language-'.length));
    }
  }
  return 'plaintext';
}

interface PrepareTreeResult {
  readonly toc: MarkdownTocItem[];
  readonly hasCodeBlocks: boolean;
}

/**
 * 在 rehype-sanitize 之后、Shiki 高亮之前执行单遍遍历：
 * 1. 对标题 ID 做 DOM Clobbering 守卫并同步更新 rehype-autolink-headings 的 href；
 * 2. 提取 h2 / h3 / h4 目录大纲 toc[]；
 * 3. 将所有 <pre><code> 语言类归一化为 20 门白名单或 plaintext，杜绝未知语言报错。
 */
function prepareSanitizedTree(root: RawHastRoot): PrepareTreeResult {
  const toc: MarkdownTocItem[] = [];
  const usedIds = new Set<string>();
  let hasCodeBlocks = false;

  const walk = (node: RawHastNode): void => {
    if (isRawElement(node)) {
      const tag = node.tagName.toLowerCase();

      // 标题 DOM Clobbering 守卫与 TOC 提取
      if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
        const rawId = typeof node.properties?.id === 'string' ? node.properties.id : '';
        if (rawId) {
          const safeId = ensureSafeUniqueId(rawId, usedIds);
          if (node.properties) {
            node.properties.id = safeId;
          }
          // 若 ID 经守卫改写，同步更新标题内部自动锚点链接
          if (safeId !== rawId && node.children) {
            for (const child of node.children) {
              if (isRawElement(child) && child.tagName === 'a' && child.properties) {
                const classes = sanitizeClassTokens(child.properties.className);
                if (classes.includes(HEADING_ANCHOR_CLASS)) {
                  child.properties.href = `#${safeId}`;
                }
              }
            }
          }

          const depth = getHeadingDepth(tag);
          const classes = sanitizeClassTokens(node.properties?.className);
          if (depth !== null && !classes.includes('sr-only')) {
            const titleText = extractHeadingTextWithoutAnchor(node).replace(/\s+/g, ' ').trim();
            if (titleText) {
              toc.push({ id: safeId, text: titleText, depth });
            }
          }
        }
      }

      // 代码块语言归一化（进入 Shiki 前锁死白名单，未知语言一律映射 plaintext）
      if (tag === 'pre' && node.children) {
        const firstCode = node.children.find(
          (child): child is RawHastElement =>
            isRawElement(child) && child.tagName.toLowerCase() === 'code',
        );
        if (firstCode) {
          hasCodeBlocks = true;
          const safeLang = extractLanguageFromCodeElement(firstCode);
          firstCode.properties = {
            ...(firstCode.properties ?? {}),
            className: [`language-${safeLang}`],
          };
        }
      }
    }

    if (node.children) {
      for (const child of node.children) {
        walk(child);
      }
    }
  };

  walk(root);
  return { toc, hasCodeBlocks };
}

// ---------------------------------------------------------------------------
// 6. HAST 裁剪与终态加固（剥离 position/注释、二次白名单校验、生成 SafeHastRoot）
// ---------------------------------------------------------------------------

function normalizeIntegerAttr(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.trunc(value);
  }
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
    return Number.parseInt(value.trim(), 10);
  }
  return undefined;
}

function normalizeStringAttr(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function extractPreLanguage(el: RawHastElement): string {
  if (el.children) {
    for (const child of el.children) {
      if (isRawElement(child) && child.tagName.toLowerCase() === 'code') {
        return extractLanguageFromCodeElement(child);
      }
    }
  }
  return 'plaintext';
}

function pruneNodeToSafeHast(node: RawHastNode): SafeHastNode[] {
  if (node.type === 'text') {
    const value = typeof node.value === 'string' ? node.value : '';
    return value.length > 0 ? [{ type: 'text', value }] : [];
  }

  if (!isRawElement(node)) {
    // 丢弃 comment / doctype / raw 等非安全节点
    return [];
  }

  const tagName = node.tagName.toLowerCase();
  if (BANNED_HTML_TAG_NAMES.has(tagName) || !SAFE_HTML_TAG_NAMES.has(tagName)) {
    return [];
  }

  const rawProps = node.properties ?? {};
  const safeProps: Record<string, SafeHastPropertyValue> = {};

  // 通用安全属性
  const id = normalizeStringAttr(rawProps.id);
  if (id) {
    safeProps.id = id;
  }
  const classes = sanitizeClassTokens(rawProps.className ?? rawProps.class);
  if (classes.length > 0) {
    safeProps.className = classes;
  }
  const title = normalizeStringAttr(rawProps.title);
  if (title) {
    safeProps.title = title;
  }
  const lang = normalizeStringAttr(rawProps.lang);
  if (lang) {
    safeProps.lang = lang;
  }
  const dir = normalizeStringAttr(rawProps.dir);
  if (dir === 'ltr' || dir === 'rtl' || dir === 'auto') {
    safeProps.dir = dir;
  }

  // 递归裁剪子节点（自闭合标签跳过子节点）
  const safeChildren: SafeHastNode[] = VOID_HTML_TAG_NAMES.has(tagName)
    ? []
    : (node.children ?? []).flatMap((child) => pruneNodeToSafeHast(child));

  // 链接：严格校验 href 协议与 // 相对协议，非法链接降级展开为纯子节点（绝不保留危险 <a>）
  if (tagName === 'a') {
    const safeHref = sanitizeSafeUrl(rawProps.href, 'href');
    if (!safeHref) {
      return safeChildren;
    }
    safeProps.href = safeHref;

    const hrefLang = normalizeStringAttr(rawProps.hrefLang);
    if (hrefLang) {
      safeProps.hrefLang = hrefLang;
    }
    const ariaLabel = normalizeStringAttr(rawProps.ariaLabel ?? rawProps['aria-label']);
    if (ariaLabel) {
      safeProps.ariaLabel = ariaLabel;
    }
    if (rawProps.ariaHidden === true || rawProps.ariaHidden === 'true' || rawProps['aria-hidden'] === 'true') {
      safeProps.ariaHidden = true;
    }
    const tabIndex = normalizeIntegerAttr(rawProps.tabIndex ?? rawProps.tabindex);
    if (tabIndex === -1 || tabIndex === 0) {
      safeProps.tabIndex = tabIndex;
    }
  }

  // 图片：严格校验 src（仅 /... 或 http/https），非法图片整节点丢弃
  if (tagName === 'img') {
    const safeSrc = sanitizeSafeUrl(rawProps.src, 'src');
    if (!safeSrc) {
      return [];
    }
    safeProps.src = safeSrc;
    safeProps.alt = typeof rawProps.alt === 'string' ? rawProps.alt : '';

    const width = normalizeIntegerAttr(rawProps.width);
    if (width !== undefined && width > 0) {
      safeProps.width = width;
    }
    const height = normalizeIntegerAttr(rawProps.height);
    if (height !== undefined && height > 0) {
      safeProps.height = height;
    }
  }

  // 表格单元格对齐与跨行列
  if (tagName === 'th' || tagName === 'td') {
    const colSpan = normalizeIntegerAttr(rawProps.colSpan);
    if (colSpan !== undefined && colSpan > 0) {
      safeProps.colSpan = colSpan;
    }
    const rowSpan = normalizeIntegerAttr(rawProps.rowSpan);
    if (rowSpan !== undefined && rowSpan > 0) {
      safeProps.rowSpan = rowSpan;
    }
    const align = normalizeStringAttr(rawProps.align)?.toLowerCase();
    if (align === 'left' || align === 'center' || align === 'right') {
      safeProps.align = align;
    }
    if (tagName === 'th') {
      const scope = normalizeStringAttr(rawProps.scope)?.toLowerCase();
      if (scope === 'col' || scope === 'row' || scope === 'colgroup' || scope === 'rowgroup') {
        safeProps.scope = scope;
      }
    }
  }

  if (tagName === 'ol') {
    const start = normalizeIntegerAttr(rawProps.start);
    if (start !== undefined && start >= 0) {
      safeProps.start = start;
    }
  }

  if (tagName === 'details' && rawProps.open === true) {
    safeProps.open = true;
  }

  // Shiki 代码高亮标签：仅放行受控 --shiki-* 样式、tabIndex 与归一化语言标识
  if (SHIKI_STYLED_TAG_NAMES.has(tagName)) {
    const safeStyle = serializeSafeShikiStyle(parseSafeShikiStyle(rawProps.style));
    if (safeStyle) {
      safeProps.style = safeStyle;
    }
    if (tagName === 'pre') {
      const tabIndex = normalizeIntegerAttr(rawProps.tabIndex ?? rawProps.tabindex);
      if (tabIndex === 0) {
        safeProps.tabIndex = 0;
      }
      safeProps.dataLanguage = extractPreLanguage(node);
    }
  }

  const element: SafeHastElement =
    Object.keys(safeProps).length > 0
      ? {
          type: 'element',
          tagName,
          properties: safeProps,
          children: safeChildren,
        }
      : {
          type: 'element',
          tagName,
          children: safeChildren,
        };

  return [element];
}

function pruneRootToSafeHast(root: RawHastRoot): SafeHastRoot {
  const children = (root.children ?? []).flatMap((child) => pruneNodeToSafeHast(child));
  return {
    type: 'root',
    children,
  };
}

function buildTruncatedSafeHast(message: string): SafeHastRoot {
  return {
    type: 'root',
    children: [
      {
        type: 'element',
        tagName: 'div',
        properties: {
          className: ['portal-markdown-truncated'],
          role: 'status',
        },
        children: [
          {
            type: 'element',
            tagName: 'p',
            children: [
              {
                type: 'text',
                value: message,
              },
            ],
          },
        ],
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// 7. 对外编译主入口
// ---------------------------------------------------------------------------

export interface CompileMarkdownOptions {
  /** 超出 512KB 容量护栏时的降级提示文案（可选，默认简体中文） */
  readonly truncatedMessage?: string;
  /** 可选自定义缓存实例（默认使用进程级 256 篇 LRU 缓存；传 null 跳过缓存） */
  readonly cache?: MarkdownAstCache | null;
}

/**
 * 将不受信任的 Markdown 原文编译为可跨 SSR 边界安全序列化的 SafeHastRoot 与 TOC 大纲。
 */
const AUTOLINK_HEADINGS_OPTIONS: RehypeAutolinkOptions = {
  behavior: 'append',
  properties: {
    className: [HEADING_ANCHOR_CLASS],
    ariaHidden: 'true',
    tabIndex: -1,
  },
  content: {
    type: 'text',
    value: '#',
  },
};

export async function compileMarkdownToSafeHast(
  markdown: string | null | undefined,
  options?: CompileMarkdownOptions,
): Promise<CompiledMarkdownResult> {
  const source = typeof markdown === 'string' ? markdown : '';
  const contentHash = createHash('sha256').update(source, 'utf8').digest('hex');

  // 1. 入口 512KB 字节容量护栏（超限立即降级，绝不进入 AST / Shiki 阻塞事件循环）
  if (Buffer.byteLength(source, 'utf8') > MAX_MARKDOWN_BYTES) {
    const truncatedMessage = options?.truncatedMessage?.trim() || DEFAULT_TRUNCATED_MESSAGE;
    return {
      ast: buildTruncatedSafeHast(truncatedMessage),
      toc: [],
      truncated: true,
      contentHash,
    };
  }

  // 2. 空白内容快速短路
  if (source.trim().length === 0) {
    return {
      ast: { type: 'root', children: [] },
      toc: [],
      truncated: false,
      contentHash,
    };
  }

  // 3. 命中或归并 SHA-256 摘要 LRU 缓存
  const runCompile = async (): Promise<CompiledMarkdownResult> => {
    const baseProcessor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkRehype, { allowDangerousHtml: false })
      .use(rehypeSlug)
      .use(rehypeAutolinkHeadings, AUTOLINK_HEADINGS_OPTIONS)
      .use(rehypeSanitize, PORTAL_SANITIZE_SCHEMA);

    const mdast = baseProcessor.parse(source);
    const sanitizedTree = (await baseProcessor.run(mdast)) as unknown as RawHastRoot;

    // 4. DOM Clobbering 守卫、TOC 提取与代码块语言白名单归一化
    const { toc, hasCodeBlocks } = prepareSanitizedTree(sanitizedTree);

    // 5. 仅在存在代码块时懒加载进程单例 Shiki 并执行 CSS 变量双主题高亮
    let finalTree = sanitizedTree;
    if (hasCodeBlocks) {
      const highlighter = await getPortalShikiHighlighter();
      const highlightProcessor = unified().use(rehypeShikiFromHighlighter, highlighter, {
        theme: PORTAL_SHIKI_THEME_NAME,
        addLanguageClass: true,
        defaultLanguage: 'plaintext',
        fallbackLanguage: 'plaintext',
        stripEndNewline: true,
        onError: () => {
          // 单块高亮异常静默降级，保障整页 SSR 永不崩溃
        },
      });
      finalTree = (await highlightProcessor.run(
        sanitizedTree as Parameters<typeof highlightProcessor.run>[0],
      )) as unknown as RawHastRoot;
    }

    // 6. 裁剪 position/注释并执行最终标签/协议/样式白名单加固
    const safeAst = pruneRootToSafeHast(finalTree);

    return {
      ast: safeAst,
      toc,
      truncated: false,
      contentHash,
    };
  };

  if (options?.cache === null) {
    return runCompile();
  }

  const targetCache = options?.cache ?? defaultMarkdownCache;
  return targetCache.getOrCompile(contentHash, runCompile);
}
