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

  // 显式拦截协议相对与危险伪协议（如 javascript:、data:、//evil.com）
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
