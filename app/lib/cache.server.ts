/**
 * SSR 进程内三维防投毒 LRU + Promise Single-Flight + ETag/304 双模缓存：
 * 1. 缓存键强制为三维元组 (siteHostKey, locale, cacheKey)，物理杜绝跨租户/跨语种投毒；
 * 2. 生产默认 TTL 30s 零回源抗突发，过期后携 If-None-Match 复用后端 304 续期；
 * 3. 开发与 E2E 设 TTL = 0 时跳过免回源窗口，每次经 Single-Flight 携 If-None-Match 条件回源零脏读；
 * 4. 写请求、草稿预览、搜索与一切非 200 错误响应永不写入缓存（遇站点/租户失效错误立即驱逐陈旧缓存）。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export interface ThreeDimCacheKey {
  /** 站点主机标识（host:<normalizedHost> | site:<siteCode> | platform-i18n） */
  readonly siteHostKey: string;
  /** 目标语种编码（如 zh-CN / en-US / default） */
  readonly locale: string;
  /** 业务子键（如 bootstrap / home / entry:PRODUCT:cloud） */
  readonly cacheKey: string;
}

export type CacheFetchOutcome<T> =
  | {
      readonly kind: 'fresh';
      readonly data: T;
      readonly etag: string | null;
      /** 显式标为 false 时（如预览态）不写入缓存 */
      readonly cacheable?: boolean;
    }
  | {
      readonly kind: 'not-modified';
    };

export interface CacheGetOptions {
  /** 覆写本次新鲜期 TTL（毫秒）；0 表示每次带 ETag 条件回源 */
  readonly ttlMs?: number;
  /** 为 true 时彻底绕过读写缓存与 Single-Flight（用于写请求、预览令牌与检索） */
  readonly bypassCache?: boolean;
  /** 发生异常时是否立即驱逐同名陈旧缓存条目（默认 true，防止停用租户残留旧值） */
  readonly evictOnError?: boolean;
}

interface StoredCacheEntry<T> {
  readonly data: T;
  readonly etag: string | null;
  freshUntil: number;
}

export interface PortalThreeDimCacheOptions {
  readonly maxEntries: number;
  readonly defaultTtlMs: number;
  readonly now?: () => number;
}

export function serializeThreeDimKey(key: ThreeDimCacheKey): string {
  return `${key.siteHostKey}|${key.locale}|${key.cacheKey}`;
}

export class PortalThreeDimCache {
  private readonly entries = new Map<string, StoredCacheEntry<unknown>>();
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly negativeUntil = new Map<string, number>();
  private readonly maxEntries: number;
  private readonly defaultTtlMs: number;
  private readonly now: () => number;

  constructor(options: PortalThreeDimCacheOptions) {
    this.maxEntries = Math.max(10, options.maxEntries);
    this.defaultTtlMs = Math.max(0, options.defaultTtlMs);
    this.now = options.now ?? (() => Date.now());
  }

  /**
   * 获取或经 Single-Flight 拉取指定三维键的数据。
   */
  async getOrFetch<T>(
    keyParts: ThreeDimCacheKey,
    fetcher: (cachedEtag: string | null) => Promise<CacheFetchOutcome<T>>,
    options: CacheGetOptions = {},
  ): Promise<T> {
    if (options.bypassCache) {
      const outcome = await fetcher(null);
      if (outcome.kind === 'not-modified') {
        throw new Error('绕过缓存的请求不应返回 304 Not Modified');
      }
      return outcome.data;
    }

    const fullKey = serializeThreeDimKey(keyParts);
    const ttlMs = options.ttlMs !== undefined ? Math.max(0, options.ttlMs) : this.defaultTtlMs;
    const currentNow = this.now();
    const existing = this.entries.get(fullKey) as StoredCacheEntry<T> | undefined;

    // 1. 新鲜期内零回源直接命中，刷新 LRU 活跃度
    if (existing && ttlMs > 0 && currentNow < existing.freshUntil) {
      this.touch(fullKey, existing);
      return existing.data;
    }

    // 2. Promise Single-Flight 并发合并：相同三维键在途只向上游发一次请求
    const activeFlight = this.inFlight.get(fullKey) as Promise<T> | undefined;
    if (activeFlight) {
      return activeFlight;
    }

    const flight = (async (): Promise<T> => {
      try {
        const outcome = await fetcher(existing?.etag ?? null);
        if (outcome.kind === 'not-modified') {
          if (!existing) {
            throw new Error(`缓存键 ${fullKey} 收到 304 但本地无陈旧快照可复用`);
          }
          existing.freshUntil = this.now() + ttlMs;
          this.touch(fullKey, existing);
          return existing.data;
        }

        if (outcome.cacheable !== false) {
          this.set(fullKey, {
            data: outcome.data,
            etag: outcome.etag,
            freshUntil: this.now() + ttlMs,
          });
        }
        return outcome.data;
      } catch (err) {
        // 任何业务/网络错误均不缓存，且按需驱逐旧条目防止停用租户陈旧快照残留
        if (options.evictOnError !== false) {
          this.entries.delete(fullKey);
        }
        throw err;
      } finally {
        this.inFlight.delete(fullKey);
      }
    })();

    this.inFlight.set(fullKey, flight);
    return flight;
  }

  /**
   * 仅用于平台级弱联动（如 ext-i18n 关闭或超时）的隔离负缓存标记。
   */
  markNegative(keyParts: ThreeDimCacheKey, ttlMs: number): void {
    const fullKey = serializeThreeDimKey(keyParts);
    this.negativeUntil.set(fullKey, this.now() + Math.max(0, ttlMs));
  }

  isNegative(keyParts: ThreeDimCacheKey): boolean {
    const fullKey = serializeThreeDimKey(keyParts);
    const until = this.negativeUntil.get(fullKey);
    if (until === undefined) return false;
    if (this.now() >= until) {
      this.negativeUntil.delete(fullKey);
      return false;
    }
    return true;
  }

  clearNegative(keyParts: ThreeDimCacheKey): void {
    this.negativeUntil.delete(serializeThreeDimKey(keyParts));
  }

  size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
    this.inFlight.clear();
    this.negativeUntil.clear();
  }

  private touch(fullKey: string, entry: StoredCacheEntry<unknown>): void {
    this.entries.delete(fullKey);
    this.entries.set(fullKey, entry);
  }

  private set(fullKey: string, entry: StoredCacheEntry<unknown>): void {
    if (this.entries.has(fullKey)) {
      this.entries.delete(fullKey);
    } else if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }
    this.entries.set(fullKey, entry);
  }
}
