import type { PortalServerConfig } from '../../server/env';
import type { I18nBundleVO, ResultEnvelope } from '../api/types';
import type { PortalThreeDimCache, ThreeDimCacheKey } from './cache.server';
import {
  getBuiltinPortalMessages,
  mergePortalI18nOverrides,
  type PortalUiMessages,
} from './i18n';

/**
 * 服务端 ext-i18n 静默弱联动加载器：
 * 1. 按独立平台键 ("platform-i18n", locale, "bundle") 复用三维缓存与 ETag/304；
 * 2. 硬限制 1500ms 超时（可经 PORTAL_I18N_TIMEOUT_MS 调整），绝不拖慢 SSR；
 * 3. 后端关闭 ext-i18n（code: 404）或超时/网络异常时写入 60s 负缓存并静默回落内置静态双语词典；
 * 4. 仅合并 `portal.` 前缀 UI 词条，防止误覆写系统后台词条。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const PLATFORM_I18N_SITE_KEY = 'platform-i18n';
const NEGATIVE_CACHE_TTL_MS = 60_000;

export interface LoadPortalUiMessagesParams {
  readonly config: PortalServerConfig;
  readonly cache: PortalThreeDimCache;
  readonly locale: string;
}

export async function loadPortalUiMessages(
  params: LoadPortalUiMessagesParams,
): Promise<PortalUiMessages> {
  const { config, cache, locale } = params;
  const normalizedLocale = locale.trim() || 'zh-CN';
  const builtin = getBuiltinPortalMessages(normalizedLocale);
  const cacheKey: ThreeDimCacheKey = {
    siteHostKey: PLATFORM_I18N_SITE_KEY,
    locale: normalizedLocale,
    cacheKey: 'bundle',
  };

  // 1. 命中 60s 负缓存直接返回静态基线，避免扩展关闭或故障期间每请求反复试探
  if (cache.isNegative(cacheKey)) {
    return builtin;
  }

  try {
    const remoteMessages = await cache.getOrFetch<Record<string, string>>(
      cacheKey,
      async (cachedEtag) => {
        const headers = new Headers({
          Accept: 'application/json',
          'X-Locale': normalizedLocale,
        });
        if (cachedEtag) {
          headers.set('If-None-Match', cachedEtag);
        }

        const url = `${config.apiUpstream}/public/ext/i18n/bundle?lang=${encodeURIComponent(normalizedLocale)}`;
        const res = await fetch(url, {
          method: 'GET',
          headers,
          redirect: 'manual',
          signal: AbortSignal.timeout(config.i18nTimeoutMs),
        });

        if (res.status === 304) {
          return { kind: 'not-modified' };
        }
        if (!res.ok) {
          throw new Error(`ext-i18n HTTP ${res.status}`);
        }

        const envelope = (await res.json()) as ResultEnvelope<I18nBundleVO>;
        if (envelope.code !== 200 || !envelope.data) {
          throw new Error(`ext-i18n code ${envelope.code}`);
        }

        return {
          kind: 'fresh',
          data: envelope.data.messages ?? {},
          etag: res.headers.get('etag') ?? envelope.data.etag ?? null,
          cacheable: true,
        };
      },
      { evictOnError: false },
    );

    return mergePortalI18nOverrides(builtin, remoteMessages);
  } catch {
    cache.markNegative(cacheKey, NEGATIVE_CACHE_TTL_MS);
    return builtin;
  }
}
