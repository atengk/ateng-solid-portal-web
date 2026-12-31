import type { PortalServerConfig } from '../../server/env';
import {
  resolveSiteHostKey,
  type PortalHostKeyResolution,
  type TrustedRequestMeta,
} from '../../server/host';
import type { CacheFetchOutcome, PortalThreeDimCache } from '../lib/cache.server';
import { mapPortalCodeToHttpStatus, PortalApiError, type PortalEndpointKind } from './errors';
import type {
  PageResult,
  PortalBootstrapVO,
  PortalCaptchaVO,
  PortalDocTreeNodeVO,
  PortalDownloadUrlVO,
  PortalDownloadVO,
  PortalDownloadsQuery,
  PortalEntriesQuery,
  PortalEntryCardVO,
  PortalEntryDetailVO,
  PortalHomeVO,
  PortalLeadSubmitRequest,
  PortalLeadSubmitVO,
  PortalSearchHitVO,
  PortalSearchQuery,
  PortalSitemapDataVO,
  ResultEnvelope,
} from './types';

/**
 * 门户 SSR 服务端回源客户端（一次性 1:1 覆盖后端 Spec 14A 全部 12 项公开端点）：
 * 1. 严格遵循 Site Host Key 二选一互斥规则（host: 只发 X-Portal-Host，site: 只发 X-Portal-Site-Code）；
 * 2. 公开读端点协同三维 LRU + Single-Flight + If-None-Match/304；
 * 3. 写请求、含 previewToken 请求、/portal/search 与所有非 200 响应严格零缓存；
 * 4. 统一解包后端 Result<T> 并将业务错码映射为强类型 PortalApiError。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export interface PortalServerClientOptions {
  readonly config: PortalServerConfig;
  readonly cache: PortalThreeDimCache;
  readonly requestMeta?: TrustedRequestMeta;
  /** 来自 /s/:siteCode 的兜底编码（非空时激活 site: 模式，刻意不发 X-Portal-Host） */
  readonly siteCode?: string | null;
  /** 当前显式语种（空值表示由后端按站点默认语种解析） */
  readonly locale?: string | null;
  /** 来自 URL 查询串的草稿预览令牌（非空时强制绕过缓存） */
  readonly previewToken?: string | null;
  /** 可选链路追踪 ID */
  readonly traceId?: string | null;
}

export interface PortalServerClient {
  readonly hostResolution: PortalHostKeyResolution;
  readonly previewMode: boolean;
  getBootstrap(): Promise<PortalBootstrapVO>;
  getHome(): Promise<PortalHomeVO>;
  getPageBySlug(slug: string): Promise<PortalEntryDetailVO>;
  pageEntries(query?: PortalEntriesQuery): Promise<PageResult<PortalEntryCardVO>>;
  getEntryDetail(entryType: string, slug: string): Promise<PortalEntryDetailVO>;
  getDocTree(): Promise<PortalDocTreeNodeVO[]>;
  pageDownloads(query?: PortalDownloadsQuery): Promise<PageResult<PortalDownloadVO>>;
  getDownloadUrl(id: string): Promise<PortalDownloadUrlVO>;
  search(query: PortalSearchQuery): Promise<PageResult<PortalSearchHitVO>>;
  getSitemapData(): Promise<PortalSitemapDataVO>;
  getCaptcha(): Promise<PortalCaptchaVO>;
  submitLead(payload: PortalLeadSubmitRequest): Promise<PortalLeadSubmitVO>;
}

function normalizePageResult<T>(raw: Partial<PageResult<T>> | null | undefined): PageResult<T> {
  return {
    records: Array.isArray(raw?.records) ? raw.records : [],
    total: Number(raw?.total ?? 0),
    size: Number(raw?.size ?? 12),
    current: Number(raw?.current ?? 1),
    pages: Number(raw?.pages ?? 0),
  };
}

function buildQueryString(params: Record<string, string | number | boolean | undefined | null>): string {
  const entries = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) return '';
  const sp = new URLSearchParams();
  for (const [key, value] of entries) {
    sp.set(key, String(value));
  }
  return `?${sp.toString()}`;
}

export function createPortalServerClient(options: PortalServerClientOptions): PortalServerClient {
  const { config, cache, requestMeta } = options;
  const hostResolution = resolveSiteHostKey({
    siteCode: options.siteCode,
    incomingHost: requestMeta?.incomingHost,
  });
  const explicitLocale = options.locale?.trim() || null;
  const previewToken = options.previewToken?.trim() || null;
  const previewMode = Boolean(previewToken);
  const cacheLocaleSegment = explicitLocale ?? 'default';

  function buildHeaders(cachedEtag: string | null, extra?: Record<string, string>): Headers {
    const headers = new Headers({
      Accept: 'application/json',
      ...extra,
    });
    // 严格遵守 Site Host Key 二选一互斥不变量
    if (hostResolution.mode === 'site') {
      headers.set('X-Portal-Site-Code', hostResolution.siteCode);
    } else if (hostResolution.portalHost) {
      headers.set('X-Portal-Host', hostResolution.portalHost);
    }
    if (explicitLocale) {
      headers.set('X-Locale', explicitLocale);
    }
    if (requestMeta?.forwardedFor) {
      headers.set('X-Forwarded-For', requestMeta.forwardedFor);
    }
    if (requestMeta?.clientIp) {
      headers.set('X-Real-IP', requestMeta.clientIp);
    }
    if (options.traceId) {
      headers.set('X-Trace-Id', options.traceId);
    }
    if (cachedEtag) {
      headers.set('If-None-Match', cachedEtag);
    }
    return headers;
  }

  async function requestUpstream<T>(params: {
    readonly method: 'GET' | 'POST';
    readonly path: string;
    readonly query?: Record<string, string | number | boolean | undefined | null>;
    readonly body?: unknown;
    readonly endpointKind: PortalEndpointKind;
    readonly cachedEtag: string | null;
    readonly allowPreviewToken?: boolean;
  }): Promise<CacheFetchOutcome<T>> {
    const queryStr = buildQueryString({
      ...params.query,
      locale: explicitLocale ?? undefined,
      previewToken: params.allowPreviewToken && previewToken ? previewToken : undefined,
    });
    const url = `${config.apiUpstream}${params.path}${queryStr}`;
    const headers = buildHeaders(
      params.method === 'GET' && !previewMode ? params.cachedEtag : null,
      params.method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
    );

    let res: Response;
    try {
      res = await fetch(url, {
        method: params.method,
        headers,
        body: params.method === 'POST' ? JSON.stringify(params.body ?? {}) : undefined,
        redirect: 'manual',
        signal: AbortSignal.timeout(config.upstreamTimeoutMs),
      });
    } catch (cause) {
      throw new PortalApiError({
        code: 503,
        httpStatus: 503,
        msg: '上游门户服务暂不可达，请稍后重试',
        endpointKind: params.endpointKind,
        cause,
      });
    }

    if (res.status === 304) {
      return { kind: 'not-modified' };
    }

    if (!res.ok) {
      const mapped = res.status === 404 && params.endpointKind === 'bootstrap' ? 503 : res.status >= 500 ? 503 : res.status;
      throw new PortalApiError({
        code: res.status,
        httpStatus: mapped,
        msg: `上游门户服务返回异常状态 ${res.status}`,
        endpointKind: params.endpointKind,
      });
    }

    let envelope: ResultEnvelope<T>;
    try {
      envelope = (await res.json()) as ResultEnvelope<T>;
    } catch (cause) {
      throw new PortalApiError({
        code: 503,
        httpStatus: 503,
        msg: '上游门户服务返回非预期响应格式',
        endpointKind: params.endpointKind,
        cause,
      });
    }

    if (envelope.code !== 200) {
      throw new PortalApiError({
        code: envelope.code,
        httpStatus: mapPortalCodeToHttpStatus(envelope.code, params.endpointKind),
        msg: envelope.msg || '门户服务请求失败',
        traceId: envelope.traceId,
        endpointKind: params.endpointKind,
      });
    }

    return {
      kind: 'fresh',
      data: envelope.data,
      etag: res.headers.get('etag'),
      cacheable: params.method === 'GET' && !previewMode,
    };
  }

  function cachedGet<T>(params: {
    readonly cacheKey: string;
    readonly path: string;
    readonly query?: Record<string, string | number | boolean | undefined | null>;
    readonly endpointKind: PortalEndpointKind;
    readonly allowPreviewToken?: boolean;
    readonly bypassCache?: boolean;
  }): Promise<T> {
    return cache.getOrFetch<T>(
      {
        siteHostKey: hostResolution.siteHostKey,
        locale: cacheLocaleSegment,
        cacheKey: params.cacheKey,
      },
      (cachedEtag) =>
        requestUpstream<T>({
          method: 'GET',
          path: params.path,
          query: params.query,
          endpointKind: params.endpointKind,
          cachedEtag,
          allowPreviewToken: params.allowPreviewToken,
        }),
      {
        bypassCache: Boolean(params.bypassCache || previewMode),
      },
    );
  }

  return {
    hostResolution,
    previewMode,

    async getBootstrap() {
      const vo = await cachedGet<PortalBootstrapVO>({
        cacheKey: 'bootstrap',
        path: '/portal/bootstrap',
        endpointKind: 'bootstrap',
        allowPreviewToken: true,
      });
      return {
        ...vo,
        enabledLocales: Array.isArray(vo.enabledLocales) ? vo.enabledLocales : [],
        socialLinks: Array.isArray(vo.socialLinks) ? vo.socialLinks : [],
        headerNavs: Array.isArray(vo.headerNavs) ? vo.headerNavs : [],
        footerNavs: Array.isArray(vo.footerNavs) ? vo.footerNavs : [],
      };
    },

    async getHome() {
      const vo = await cachedGet<PortalHomeVO>({
        cacheKey: 'home',
        path: '/portal/home',
        endpointKind: 'content',
        allowPreviewToken: true,
      });
      return {
        ...vo,
        blocks: Array.isArray(vo.blocks) ? vo.blocks : [],
      };
    },

    async getPageBySlug(slug: string) {
      const encodedSlug = encodeURIComponent(slug);
      return cachedGet<PortalEntryDetailVO>({
        cacheKey: `page:${slug}`,
        path: `/portal/pages/${encodedSlug}`,
        endpointKind: 'content',
        allowPreviewToken: true,
      });
    },

    async pageEntries(query: PortalEntriesQuery = {}) {
      const keySuffix = buildQueryString({
        entryType: query.entryType,
        categoryId: query.categoryId,
        categoryCode: query.categoryCode,
        featured: query.featured,
        keyword: query.keyword,
        current: query.current ?? 1,
        size: query.size ?? 12,
      });
      const raw = await cachedGet<PageResult<PortalEntryCardVO>>({
        cacheKey: `entries${keySuffix}`,
        path: '/portal/entries',
        query: {
          entryType: query.entryType,
          categoryId: query.categoryId,
          categoryCode: query.categoryCode,
          featured: query.featured,
          keyword: query.keyword,
          current: query.current ?? 1,
          size: query.size ?? 12,
        },
        endpointKind: 'content',
      });
      return normalizePageResult(raw);
    },

    async getEntryDetail(entryType: string, slug: string) {
      const encodedType = encodeURIComponent(entryType);
      const encodedSlug = encodeURIComponent(slug);
      const vo = await cachedGet<PortalEntryDetailVO>({
        cacheKey: `entry:${entryType}:${slug}`,
        path: `/portal/entries/${encodedType}/${encodedSlug}`,
        endpointKind: 'content',
        allowPreviewToken: true,
      });
      return {
        ...vo,
        relatedProducts: Array.isArray(vo.relatedProducts) ? vo.relatedProducts : [],
        relatedCases: Array.isArray(vo.relatedCases) ? vo.relatedCases : [],
        relatedDownloads: Array.isArray(vo.relatedDownloads) ? vo.relatedDownloads : [],
      };
    },

    async getDocTree() {
      const list = await cachedGet<PortalDocTreeNodeVO[]>({
        cacheKey: 'docs:tree',
        path: '/portal/docs/tree',
        endpointKind: 'content',
      });
      return Array.isArray(list) ? list : [];
    },

    async pageDownloads(query: PortalDownloadsQuery = {}) {
      const keySuffix = buildQueryString({
        categoryId: query.categoryId,
        categoryCode: query.categoryCode,
        keyword: query.keyword,
        current: query.current ?? 1,
        size: query.size ?? 12,
      });
      const raw = await cachedGet<PageResult<PortalDownloadVO>>({
        cacheKey: `downloads${keySuffix}`,
        path: '/portal/downloads',
        query: {
          categoryId: query.categoryId,
          categoryCode: query.categoryCode,
          keyword: query.keyword,
          current: query.current ?? 1,
          size: query.size ?? 12,
        },
        endpointKind: 'content',
      });
      return normalizePageResult(raw);
    },

    async getDownloadUrl(id: string) {
      return cachedGet<PortalDownloadUrlVO>({
        cacheKey: `download-url:${id}`,
        path: `/portal/downloads/${encodeURIComponent(id)}/url`,
        endpointKind: 'content',
        bypassCache: true,
      });
    },

    async search(query: PortalSearchQuery) {
      const raw = await cachedGet<PageResult<PortalSearchHitVO>>({
        cacheKey: 'search',
        path: '/portal/search',
        query: {
          keyword: query.keyword,
          entryType: query.entryType,
          current: query.current ?? 1,
          size: query.size ?? 12,
        },
        endpointKind: 'content',
        bypassCache: true,
      });
      return normalizePageResult(raw);
    },

    async getSitemapData() {
      const vo = await cachedGet<PortalSitemapDataVO>({
        cacheKey: 'sitemap-data',
        path: '/portal/sitemap-data',
        endpointKind: 'content',
      });
      return {
        ...vo,
        enabledLocales: Array.isArray(vo.enabledLocales) ? vo.enabledLocales : [],
        entries: Array.isArray(vo.entries) ? vo.entries : [],
      };
    },

    async getCaptcha() {
      return cachedGet<PortalCaptchaVO>({
        cacheKey: 'captcha',
        path: '/portal/captcha',
        endpointKind: 'other',
        bypassCache: true,
      });
    },

    async submitLead(payload: PortalLeadSubmitRequest) {
      const outcome = await requestUpstream<PortalLeadSubmitVO>({
        method: 'POST',
        path: '/portal/leads',
        body: payload,
        endpointKind: 'other',
        cachedEtag: null,
      });
      if (outcome.kind === 'not-modified') {
        throw new PortalApiError({
          code: 503,
          httpStatus: 503,
          msg: '提交留资接口返回非预期 304 状态',
          endpointKind: 'other',
        });
      }
      return outcome.data;
    },
  };
}
