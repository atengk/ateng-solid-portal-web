import type { PortalEntryCardVO, PortalHomeBlockVO } from '~/api/types';
import { portalHref, type RouteScope } from '~/lib/route-scope';
import { isExternalHttpUrl, sanitizeSafeUrl } from '~/lib/safe-hast';

/**
 * 门户首页区块与内容卡片的纯同构数据提取、日期格式化与安全链接解析工具：
 * 1. 严格收口后端自由 JSON 字段（`config`、`content`、`extra`、`extraI18n`）的宽容读取，零运行时异常；
 * 2. 统一将站内链接经 `portalHref()` 绑定 4 态 `Route Scope`，对外链执行 `sanitizeSafeUrl` 白名单校验；
 * 3. 提供 FAQ 条目提取器供首页区块视图与 `meta()` 的 `FAQPage` JSON-LD 单源复用。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export interface PortalKeyValueMetric {
  readonly label: string;
  readonly value: string;
}

export interface PortalCtaLink {
  readonly label: string;
  readonly href: string;
  readonly external: boolean;
}

export interface PortalFaqEntry {
  readonly question: string;
  readonly answer: string;
}

export function asPlainRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

export function readTrimmedString(value: unknown): string {
  if (typeof value === 'string') {
    return value.trim();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return '';
}

export function clampGridColumns(raw: unknown, fallback: number, min = 2, max = 6): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.trunc(num)));
}

/**
 * 解析并安全清洗区块/卡片链接（站内路径经 `portalHref()` 继承 4 态作用域，外链强校安全协议）。
 */
export function resolveScopedSafeLink(
  rawHref: unknown,
  scope: RouteScope,
  defaultLocale: string,
): { readonly href: string; readonly external: boolean } | null {
  const raw = readTrimmedString(rawHref);
  if (!raw) {
    return null;
  }

  if (isExternalHttpUrl(raw)) {
    const safeExternal = sanitizeSafeUrl(raw, 'href');
    return safeExternal ? { href: safeExternal, external: true } : null;
  }

  if (/^(mailto:|tel:|#)/i.test(raw)) {
    const safeDirect = sanitizeSafeUrl(raw, 'href');
    return safeDirect ? { href: safeDirect, external: false } : null;
  }

  // 显式拦截协议相对、反斜杠与任意 scheme 伪协议（如 javascript:、data:、vbscript:、//evil.com），
  // 严禁在未排雷前对非 `/` 开头字符串盲目补 `/` 导致 javascript:alert(1) 退化为站内相对路径。
  if (
    raw.startsWith('//') ||
    raw.startsWith('/\\') ||
    raw.startsWith('\\') ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)
  ) {
    return null;
  }

  const safeInternal = sanitizeSafeUrl(raw.startsWith('/') ? raw : `/${raw}`, 'href');
  if (!safeInternal || isExternalHttpUrl(safeInternal)) {
    return null;
  }

  return {
    href: portalHref(scope, safeInternal, { defaultLocale }),
    external: false,
  };
}

/** 解析区块 CTA 对象（`{ label, href }`，同时兼容历史 `url` 别名） */
export function parseBlockCta(
  raw: unknown,
  scope: RouteScope,
  defaultLocale: string,
): PortalCtaLink | null {
  const rec = asPlainRecord(raw);
  const label = readTrimmedString(rec.label);
  const resolved = resolveScopedSafeLink(rec.href ?? rec.url, scope, defaultLocale);
  if (!label || !resolved) {
    return null;
  }
  return {
    label,
    href: resolved.href,
    external: resolved.external,
  };
}

/** 提取键值对列表（供产品 `extraI18n.specs` 与案例 `extraI18n.metrics` 宽容复用） */
export function extractLocalizedKeyValuePairs(raw: unknown): PortalKeyValueMetric[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: PortalKeyValueMetric[] = [];
  for (const item of raw) {
    const rec = asPlainRecord(item);
    const label = readTrimmedString(rec.label ?? rec.name ?? rec.key);
    const value = readTrimmedString(rec.value);
    if (label && value) {
      result.push({ label, value });
    }
  }
  return result;
}

/** 提取卡片所属行业/客户名等本地化元信息 */
export function extractCaseCardMeta(card: PortalEntryCardVO): {
  readonly clientName: string;
  readonly industry: string;
  readonly metrics: PortalKeyValueMetric[];
} {
  const extraI18n = asPlainRecord(card.extraI18n);
  const extra = asPlainRecord(card.extra);
  const clientName = readTrimmedString(
    extraI18n.clientName ?? extraI18n.companyName ?? extra.clientName ?? extra.companyName,
  );
  const industry = readTrimmedString(extraI18n.industry ?? extra.industry ?? card.categoryName);
  const metrics = extractLocalizedKeyValuePairs(extraI18n.metrics ?? extra.metrics);
  return { clientName, industry, metrics };
}

/** 提取产品卡片规格数量 */
export function extractProductSpecCount(card: PortalEntryCardVO): number {
  const extraI18n = asPlainRecord(card.extraI18n);
  const extra = asPlainRecord(card.extra);
  return extractLocalizedKeyValuePairs(extraI18n.specs ?? extra.specs).length;
}

/** 提取产品详情本地化规格参数表（兼容 label / name / key） */
export function extractProductSpecs(
  extraI18n: Record<string, unknown> | null | undefined,
  extra: Record<string, unknown> | null | undefined,
): PortalKeyValueMetric[] {
  const i18nRec = asPlainRecord(extraI18n);
  const baseRec = asPlainRecord(extra);
  const localized = extractLocalizedKeyValuePairs(i18nRec.specs);
  return localized.length > 0 ? localized : extractLocalizedKeyValuePairs(baseRec.specs);
}

/** 提取新闻/公告本地化来源、作者与标签列表 */
export function extractNewsArticleMeta(
  extraI18n: Record<string, unknown> | null | undefined,
  extra: Record<string, unknown> | null | undefined,
): {
  readonly source: string;
  readonly author: string;
  readonly tags: string[];
} {
  const i18nRec = asPlainRecord(extraI18n);
  const baseRec = asPlainRecord(extra);
  const source = readTrimmedString(i18nRec.source ?? baseRec.source);
  const author = readTrimmedString(i18nRec.author ?? baseRec.author);
  const rawTags = Array.isArray(i18nRec.tags)
    ? i18nRec.tags
    : Array.isArray(baseRec.tags)
      ? baseRec.tags
      : [];
  const tags = rawTags
    .map((item) => readTrimmedString(item))
    .filter((tag, index, arr) => tag.length > 0 && arr.indexOf(tag) === index);
  return { source, author, tags };
}

export interface PortalCategoryOption {
  readonly code: string;
  readonly name: string;
}

/** 从无筛选快照条目列表中去重提取稳定分类胶囊，确保选中某分类时不丢失其他分类 */
export function extractStableCategories(
  records: readonly {
    readonly categoryCode?: string | null;
    readonly categoryName?: string | null;
  }[],
): PortalCategoryOption[] {
  const seen = new Set<string>();
  const categories: PortalCategoryOption[] = [];
  for (const item of records) {
    const code = item.categoryCode?.trim();
    const name = item.categoryName?.trim();
    if (!code || !name) {
      continue;
    }
    const key = code.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      categories.push({ code, name });
    }
  }
  return categories;
}

/** 格式化文件体积（字节 -> B / KB / MB / GB） */
export function formatPortalFileSize(rawBytes: number | string | null | undefined): string {
  const bytes = Number(rawBytes ?? 0);
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** 纯文本关键词安全高亮切片结果（全仓零 dangerouslySetInnerHTML） */
export interface HighlightSegment {
  readonly text: string;
  readonly matched: boolean;
}

/**
 * 将纯文本按搜索关键词切分为普通/高亮片段数组（正则特殊字符全量转义，支持空格分隔多词，防 ReDoS 与 XSS）。
 */
export function splitHighlightSegments(
  sourceText: string | null | undefined,
  rawKeyword: string | null | undefined,
): HighlightSegment[] {
  const text = sourceText ?? '';
  if (!text) {
    return [];
  }
  const tokens = (rawKeyword ?? '')
    .trim()
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 0)
    .slice(0, 6);

  if (tokens.length === 0) {
    return [{ text, matched: false }];
  }

  // 按长度降序优先匹配长词并全量转义正则元字符
  const escapedPattern = Array.from(new Set(tokens))
    .sort((a, b) => b.length - a.length)
    .map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');

  if (!escapedPattern) {
    return [{ text, matched: false }];
  }

  const matcher = new RegExp(`(${escapedPattern})`, 'gi');
  const rawParts = text.split(matcher);
  const lowerTokens = new Set(tokens.map((t) => t.toLowerCase()));

  const segments: HighlightSegment[] = [];
  for (const part of rawParts) {
    if (!part) {
      continue;
    }
    segments.push({
      text: part,
      matched: lowerTokens.has(part.toLowerCase()),
    });
  }
  return segments;
}

/** 将后端时间字符串格式化为简洁日期（YYYY-MM-DD） */
export function formatPortalDate(rawTime: string | null | undefined): string {
  if (!rawTime) {
    return '';
  }
  const trimmed = rawTime.trim();
  const dateMatch = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  if (dateMatch?.[1]) {
    return dateMatch[1];
  }
  const parsed = Date.parse(trimmed);
  if (Number.isFinite(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return trimmed;
}

/** 提取单个 `faq` 区块中的合法问答条目 */
export function extractFaqBlockItems(block: PortalHomeBlockVO): PortalFaqEntry[] {
  if (block.blockType.trim().toLowerCase() !== 'faq') {
    return [];
  }
  const content = asPlainRecord(block.content);
  if (!Array.isArray(content.items)) {
    return [];
  }
  const items: PortalFaqEntry[] = [];
  for (const raw of content.items) {
    const rec = asPlainRecord(raw);
    const question = readTrimmedString(rec.question ?? rec.q);
    const answer = readTrimmedString(rec.answer ?? rec.a);
    if (question && answer) {
      items.push({ question, answer });
    }
  }
  return items;
}

/** 从首页全部区块中按展示顺序汇总所有有效 FAQ 条目（供首页 `meta()` 自动输出 `FAQPage` JSON-LD） */
export function collectHomeFaqItems(blocks: readonly PortalHomeBlockVO[]): PortalFaqEntry[] {
  const sorted = sortPortalHomeBlocks(blocks);
  const all: PortalFaqEntry[] = [];
  for (const block of sorted) {
    if (block.blockType.trim().toLowerCase() === 'faq') {
      all.push(...extractFaqBlockItems(block));
    }
  }
  return all;
}

/** 按 `sort` 升序排列首页区块（稳定保序） */
export function sortPortalHomeBlocks(blocks: readonly PortalHomeBlockVO[]): PortalHomeBlockVO[] {
  return blocks
    .map((block, index) => ({ block, index }))
    .sort((a, b) => {
      const sortDiff = (a.block.sort ?? 0) - (b.block.sort ?? 0);
      return sortDiff !== 0 ? sortDiff : a.index - b.index;
    })
    .map((item) => item.block);
}
