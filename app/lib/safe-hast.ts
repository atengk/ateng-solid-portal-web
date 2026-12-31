/**
 * 安全内容管线（Safe Content Pipeline）前后端同构类型与纵深二次校验策略：
 * 1. 定义可 JSON 序列化的精简 SafeHastRoot / SafeHastNode / TOC 类型契约；
 * 2. 提供标签白名单、URL 安全协议白名单（含协议相对 // 与控制字符拦截）及 Shiki CSS 变量内联样式解析器；
 * 3. 本模块零服务端依赖，同时服务于服务端编译裁剪与客户端 <SafeMarkdownView> 二次防御校验。
 *
 * @author Ateng
 * @since 2027-01-01
 */

// ---------------------------------------------------------------------------
// 1. SafeHast 可序列化结构与编译结果类型
// ---------------------------------------------------------------------------

/** 精简纯文本节点 */
export interface SafeHastText {
  readonly type: 'text';
  readonly value: string;
}

/** 受控节点属性值（仅允许可 JSON 序列化的基础值与字符串列表） */
export type SafeHastPropertyValue = string | number | boolean | readonly string[];

/** 精简安全元素节点（不含位置信息、注释节点与原始 HTML 节点） */
export interface SafeHastElement {
  readonly type: 'element';
  readonly tagName: string;
  readonly properties?: Readonly<Record<string, SafeHastPropertyValue>>;
  readonly children: readonly SafeHastNode[];
}

export type SafeHastNode = SafeHastElement | SafeHastText;

/** 服务端安全编译管线产出的根节点 */
export interface SafeHastRoot {
  readonly type: 'root';
  readonly children: readonly SafeHastNode[];
}

/** 文档大纲目录条目（仅提取 h2 / h3 / h4） */
export interface MarkdownTocItem {
  /** 标题锚点 ID（不含 #） */
  readonly id: string;
  /** 纯文本标题（已剥离锚点符号） */
  readonly text: string;
  /** 标题层级 */
  readonly depth: 2 | 3 | 4;
}

/** 服务端 Markdown 安全编译完整产物 */
export interface CompiledMarkdownResult {
  readonly ast: SafeHastRoot;
  readonly toc: readonly MarkdownTocItem[];
  /** 是否触发 512KB 容量护栏降级 */
  readonly truncated: boolean;
  /** 原文 SHA-256 摘要（十六进制小写） */
  readonly contentHash: string;
}

// ---------------------------------------------------------------------------
// 2. 标签白名单、高危禁入标签与受控语言白名单
// ---------------------------------------------------------------------------

/** 明确封禁的高危/可执行/交互容器标签（连同子树一并丢弃） */
export const BANNED_HTML_TAG_NAMES: ReadonlySet<string> = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'form',
  'input',
  'textarea',
  'select',
  'button',
  'svg',
  'math',
  'style',
  'link',
  'meta',
  'base',
  'head',
  'html',
  'body',
  'template',
  'noscript',
  'applet',
  'frame',
  'frameset',
  'canvas',
  'audio',
  'video',
  'source',
  'picture',
]);

/** 前后端双层共享的安全 HTML 标签白名单 */
export const SAFE_HTML_TAG_NAMES: ReadonlySet<string> = new Set([
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'br',
  'hr',
  'blockquote',
  'pre',
  'code',
  'span',
  'div',
  'section',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'a',
  'img',
  'strong',
  'b',
  'em',
  'i',
  'del',
  's',
  'ins',
  'mark',
  'sub',
  'sup',
  'kbd',
  'samp',
  'var',
  'q',
  'abbr',
  'details',
  'summary',
  'figure',
  'figcaption',
  'ruby',
  'rt',
  'rp',
]);

/** 空内容自闭合标签集合（React.createElement 严禁传 children） */
export const VOID_HTML_TAG_NAMES: ReadonlySet<string> = new Set(['br', 'hr', 'img']);

/** 允许携带受控 --shiki-* 内联样式的代码高亮标签 */
export const SHIKI_STYLED_TAG_NAMES: ReadonlySet<string> = new Set(['pre', 'code', 'span']);

/** 20 门企业高频代码高亮语言白名单（按 Spec 14B 锁定） */
export const PORTAL_SHIKI_LANGUAGES = [
  'bash',
  'sh',
  'shell',
  'ts',
  'tsx',
  'js',
  'jsx',
  'json',
  'yaml',
  'yml',
  'java',
  'sql',
  'xml',
  'html',
  'css',
  'dockerfile',
  'nginx',
  'markdown',
  'diff',
  'http',
] as const;

export type PortalShikiLanguage = (typeof PORTAL_SHIKI_LANGUAGES)[number];

const PORTAL_SHIKI_LANGUAGE_SET: ReadonlySet<string> = new Set(PORTAL_SHIKI_LANGUAGES);

const SHIKI_LANGUAGE_ALIASES: Readonly<Record<string, PortalShikiLanguage>> = {
  typescript: 'ts',
  javascript: 'js',
  md: 'markdown',
  docker: 'dockerfile',
  shellscript: 'shell',
};

/** 归一化代码块语言标识，未收录或非法字符一律静默降级为 plaintext */
export function normalizeShikiLanguage(rawLang: string | undefined | null): string {
  if (!rawLang) {
    return 'plaintext';
  }
  const normalized = rawLang.trim().toLowerCase();
  if (!normalized || !/^[a-z0-9-]+$/.test(normalized)) {
    return 'plaintext';
  }
  if (PORTAL_SHIKI_LANGUAGE_SET.has(normalized)) {
    return normalized;
  }
  return SHIKI_LANGUAGE_ALIASES[normalized] ?? 'plaintext';
}

// ---------------------------------------------------------------------------
// 3. URL 安全协议校验与外链判断
// ---------------------------------------------------------------------------

// eslint-disable-next-line no-control-regex
const ASCII_CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/g;
const SAFE_HREF_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:', 'mailto:', 'tel:']);
const SAFE_SRC_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:']);

/**
 * 校验并清洗 URL（供 a[href] 与 img[src] 前后端双层复用）：
 * - 先剥离 ASCII 控制字符与首尾空白，防范 \tjavascript: 等绕过；
 * - 拒绝 //、/\、\ 等协议相对路径与非白名单协议（javascript:/data:/vbscript:/file:）；
 * - href 允许 # 锚点、/... 站内路径与 http/https/mailto/tel；
 * - src 仅允许 /... 站内路径与 http/https。
 */
export function sanitizeSafeUrl(
  rawUrl: unknown,
  kind: 'href' | 'src',
): string | null {
  if (typeof rawUrl !== 'string') {
    return null;
  }
  const cleaned = rawUrl.replace(ASCII_CONTROL_CHARS_RE, '').trim();
  if (!cleaned) {
    return null;
  }

  // 显式拦截协议相对 URL 及反斜杠规范化绕过（//evil.com、/\evil.com、\evil.com）
  if (cleaned.startsWith('//') || cleaned.startsWith('/\\') || cleaned.startsWith('\\')) {
    return null;
  }

  // 页内锚点仅放行给 href
  if (cleaned.startsWith('#')) {
    return kind === 'href' ? cleaned : null;
  }

  // 站内绝对路径（单斜杠开头且非 // 或 /\）
  if (cleaned.startsWith('/')) {
    return cleaned;
  }

  // 其余情形必须可解析为显式白名单绝对协议
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return null;
  }

  const allowedProtocols = kind === 'href' ? SAFE_HREF_PROTOCOLS : SAFE_SRC_PROTOCOLS;
  if (!allowedProtocols.has(parsed.protocol)) {
    return null;
  }

  return cleaned;
}

/** 判断已清洗的 URL 是否为外部 HTTP(S) 链接 */
export function isExternalHttpUrl(safeUrl: string): boolean {
  return /^https?:\/\//i.test(safeUrl);
}

// ---------------------------------------------------------------------------
// 4. Shiki 内联样式二次白名单解析（仅放行 5 项受控排版属性与 --shiki-* 变量）
// ---------------------------------------------------------------------------

/** 受控 Shiki 内联样式对象（与 React.CSSProperties 兼容） */
export interface SafeShikiStyle {
  color?: string;
  backgroundColor?: string;
  fontStyle?: string;
  fontWeight?: string;
  textDecoration?: string;
}

const UNSAFE_CSS_VALUE_RE = /(?:url\s*\(|expression\s*\(|javascript:|\/\*|\*\/|\\|\{|\}|@import)/i;
const SAFE_SHIKI_COLOR_RE =
  /^(?:var\(--shiki-[a-z0-9-]+(?:\s*,\s*(?:inherit|transparent|currentcolor))?\)|inherit|transparent|currentcolor)$/i;
const SAFE_FONT_STYLE_RE = /^(?:normal|italic|oblique|inherit)$/i;
const SAFE_FONT_WEIGHT_RE = /^(?:normal|bold|bolder|lighter|inherit|[1-9]00)$/i;
const SAFE_TEXT_DECORATION_RE =
  /^(?:none|underline|line-through|overline|inherit)(?:\s+(?:none|underline|line-through|overline))*$/i;

/**
 * 严格解析 Shiki 输出的内联 style 字符串：
 * - 仅接受 color、background-color、font-style、font-weight、text-decoration 五项；
 * - color / background-color 的值必须指向 var(--shiki-*) 或 inherit/transparent/currentColor；
 * - 拦截任何 url(...)、expression(...)、任意自定义颜色或布局样式，返回 undefined 表示全部丢弃。
 */
export function parseSafeShikiStyle(rawStyle: unknown): SafeShikiStyle | undefined {
  if (typeof rawStyle !== 'string' || rawStyle.trim().length === 0) {
    return undefined;
  }

  const style: SafeShikiStyle = {};
  let acceptedCount = 0;

  for (const declaration of rawStyle.split(';')) {
    const colonIndex = declaration.indexOf(':');
    if (colonIndex <= 0) {
      continue;
    }

    const rawProp = declaration.slice(0, colonIndex).trim().toLowerCase();
    const rawValue = declaration.slice(colonIndex + 1).trim();
    if (!rawValue || UNSAFE_CSS_VALUE_RE.test(rawValue)) {
      continue;
    }

    switch (rawProp) {
      case 'color': {
        if (SAFE_SHIKI_COLOR_RE.test(rawValue)) {
          style.color = rawValue;
          acceptedCount += 1;
        }
        break;
      }
      case 'background-color': {
        if (SAFE_SHIKI_COLOR_RE.test(rawValue)) {
          style.backgroundColor = rawValue;
          acceptedCount += 1;
        }
        break;
      }
      case 'font-style': {
        if (SAFE_FONT_STYLE_RE.test(rawValue)) {
          style.fontStyle = rawValue;
          acceptedCount += 1;
        }
        break;
      }
      case 'font-weight': {
        if (SAFE_FONT_WEIGHT_RE.test(rawValue)) {
          style.fontWeight = rawValue;
          acceptedCount += 1;
        }
        break;
      }
      case 'text-decoration': {
        if (SAFE_TEXT_DECORATION_RE.test(rawValue)) {
          style.textDecoration = rawValue;
          acceptedCount += 1;
        }
        break;
      }
      default:
        break;
    }
  }

  return acceptedCount > 0 ? style : undefined;
}

/** 将受控 SafeShikiStyle 序列化回标准 CSS 声明串（用于服务端精简 AST 存储） */
export function serializeSafeShikiStyle(style: SafeShikiStyle | undefined): string | undefined {
  if (!style) {
    return undefined;
  }
  const parts: string[] = [];
  if (style.backgroundColor) {
    parts.push(`background-color:${style.backgroundColor}`);
  }
  if (style.color) {
    parts.push(`color:${style.color}`);
  }
  if (style.fontStyle) {
    parts.push(`font-style:${style.fontStyle}`);
  }
  if (style.fontWeight) {
    parts.push(`font-weight:${style.fontWeight}`);
  }
  if (style.textDecoration) {
    parts.push(`text-decoration:${style.textDecoration}`);
  }
  return parts.length > 0 ? parts.join(';') : undefined;
}

// ---------------------------------------------------------------------------
// 5. 安全类名清洗与纯文本提取工具
// ---------------------------------------------------------------------------

const SAFE_CLASS_TOKEN_RE = /^[a-zA-Z0-9_-]{1,64}$/;

/** 清洗 class / className 属性为安全类名数组 */
export function sanitizeClassTokens(rawClass: unknown): string[] {
  const rawTokens: string[] = [];
  if (typeof rawClass === 'string') {
    rawTokens.push(...rawClass.split(/\s+/));
  } else if (Array.isArray(rawClass)) {
    for (const item of rawClass) {
      if (typeof item === 'string') {
        rawTokens.push(...item.split(/\s+/));
      }
    }
  }

  const seen = new Set<string>();
  const result: string[] = [];
  for (const token of rawTokens) {
    const trimmed = token.trim();
    if (trimmed && SAFE_CLASS_TOKEN_RE.test(trimmed) && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result;
}

/** 递归提取 SafeHast 节点子树中的纯文本（用于 TOC 标题与代码块一键复制） */
export function extractSafeHastText(nodes: readonly SafeHastNode[]): string {
  let text = '';
  for (const node of nodes) {
    if (node.type === 'text') {
      text += node.value;
    } else if (node.type === 'element' && node.children.length > 0) {
      text += extractSafeHastText(node.children);
    }
  }
  return text;
}
