/**
 * 后端 /portal/** 全部 12 项公开端点及 /public/ext/i18n/bundle 1:1 强类型契约声明。
 * 严格遵循 contracts.md：所有雪花主外键统一为 string，列表字段空态保底 []。
 *
 * @author Ateng
 * @since 2027-01-01
 */

/** 后端统一响应信封（对齐 ateng-boot-core Result<T>） */
export interface ResultEnvelope<T> {
  readonly code: number;
  readonly msg: string;
  readonly data: T;
  readonly timestamp?: number;
  readonly success?: boolean;
  readonly traceId?: string;
}

/** 后端统一分页出参（对齐 PageResult<T>） */
export interface PageResult<T> {
  readonly records: T[];
  readonly total: number;
  readonly size: number;
  readonly current: number;
  readonly pages: number;
}

export type PortalEntryType = 'PAGE' | 'PRODUCT' | 'CASE' | 'NEWS' | 'NOTICE' | 'DOC';

export type PortalBlockType =
  | 'hero'
  | 'stats'
  | 'features'
  | 'products_showcase'
  | 'cases_showcase'
  | 'logo_wall'
  | 'testimonials'
  | 'news_showcase'
  | 'faq'
  | 'cta_banner';

export type PortalColorMode = 'system' | 'light' | 'dark';

export type PortalLeadType = 'DEMO' | 'LICENSE' | 'CUSTOM' | 'OTHER';

export interface PortalNavVO {
  readonly id: string;
  readonly parentId: string;
  readonly position: 'HEADER' | 'FOOTER' | string;
  readonly title: string;
  readonly titleI18n?: Record<string, string> | null;
  readonly linkType: 'INTERNAL' | 'EXTERNAL' | 'GROUP' | string;
  readonly linkUrl: string | null;
  readonly openNewTab: boolean;
  readonly sort: number;
  readonly visible: boolean;
  readonly children: PortalNavVO[];
}

/** 1. GET /portal/bootstrap */
export interface PortalBootstrapVO {
  readonly siteId: string;
  readonly siteCode: string;
  readonly primaryDomain: string | null;
  readonly defaultLocale: string;
  readonly currentLocale: string;
  readonly enabledLocales: string[];
  readonly siteName: string | null;
  readonly siteTagline: string | null;
  readonly slogan: string | null;
  readonly seoTitleSuffix: string | null;
  readonly seoDescription: string | null;
  readonly seoKeywords: string | null;
  readonly themePrimaryColor: string | null;
  readonly defaultColorMode: PortalColorMode | string | null;
  readonly logoUrl: string | null;
  readonly darkLogoUrl: string | null;
  readonly faviconUrl: string | null;
  readonly icpNumber: string | null;
  readonly icpUrl: string | null;
  readonly policeNumber: string | null;
  readonly policeUrl: string | null;
  readonly contactEmail: string | null;
  readonly contactPhone: string | null;
  readonly contactAddress: string | null;
  readonly copyrightText: string | null;
  readonly footerSummary: string | null;
  readonly socialLinks: Array<Record<string, unknown>>;
  readonly headerNavs: PortalNavVO[];
  readonly footerNavs: PortalNavVO[];
  readonly leadEnabled: boolean;
  readonly leadCaptchaEnabled: boolean;
  readonly siteVersion: number | string;
  readonly previewMode: boolean;
}

export interface PortalEntryBriefVO {
  readonly id: string;
  readonly entryType: PortalEntryType | string;
  readonly slug: string;
  readonly title: string;
}

/** 4. GET /portal/entries 列表卡片 */
export interface PortalEntryCardVO {
  readonly id: string;
  readonly entryType: PortalEntryType | string;
  readonly categoryId: string | null;
  readonly categoryCode: string | null;
  readonly categoryName: string | null;
  readonly slug: string;
  readonly localeCode: string;
  readonly title: string;
  readonly summary: string | null;
  readonly coverUrl: string | null;
  readonly isPinned: number;
  readonly isFeatured: number;
  readonly sort: number;
  readonly viewCount: number | string;
  readonly publishTime: string | null;
  readonly updateTime: string | null;
  readonly extra: Record<string, unknown> | null;
  readonly extraI18n: Record<string, unknown> | null;
}

export interface PortalHomeBlockVO {
  readonly id: string;
  readonly blockType: PortalBlockType | string;
  readonly blockCode: string;
  readonly status: 'DRAFT' | 'PUBLISHED' | string;
  readonly sort: number;
  readonly localeCode: string;
  readonly title: string | null;
  readonly subtitle: string | null;
  readonly config: Record<string, unknown>;
  readonly content: Record<string, unknown>;
  readonly embeddedItems: PortalEntryCardVO[];
}

/** 2. GET /portal/home */
export interface PortalHomeVO {
  readonly siteId: string;
  readonly siteCode: string;
  readonly currentLocale: string;
  readonly siteVersion: number | string;
  readonly previewMode: boolean;
  readonly blocks: PortalHomeBlockVO[];
}

export interface PortalRelatedDownloadVO {
  readonly id: string;
  readonly title: string;
  readonly summary: string | null;
  readonly coverUrl: string | null;
  readonly fileName: string;
  readonly fileExt: string;
  readonly fileSize: number | string;
  readonly versionLabel: string | null;
  readonly downloadCount: number | string;
}

/** 3. GET /portal/pages/{slug} & 5. GET /portal/entries/{entryType}/{slug} */
export interface PortalEntryDetailVO {
  readonly id: string;
  readonly entryType: PortalEntryType | string;
  readonly categoryId: string | null;
  readonly categoryCode: string | null;
  readonly categoryName: string | null;
  readonly slug: string;
  readonly localeCode: string;
  readonly status: string;
  readonly title: string;
  readonly summary: string | null;
  readonly contentMd: string;
  readonly coverUrl: string | null;
  readonly isPinned: number;
  readonly isFeatured: number;
  readonly sort: number;
  readonly viewCount: number | string;
  readonly publishTime: string | null;
  readonly updateTime: string | null;
  readonly seoTitle: string | null;
  readonly seoDescription: string | null;
  readonly seoKeywords: string | null;
  readonly extra: Record<string, unknown> | null;
  readonly extraI18n: Record<string, unknown> | null;
  readonly relatedProducts: PortalEntryCardVO[];
  readonly relatedCases: PortalEntryCardVO[];
  readonly relatedDownloads: PortalRelatedDownloadVO[];
  readonly prevEntry: PortalEntryBriefVO | null;
  readonly nextEntry: PortalEntryBriefVO | null;
  readonly previewMode: boolean;
}

export interface PortalDocTreeItemVO {
  readonly id: string;
  readonly categoryId: string | null;
  readonly slug: string;
  readonly title: string;
  readonly status: string;
  readonly sort: number;
  readonly availableLocales: string[];
}

/** 6. GET /portal/docs/tree */
export interface PortalDocTreeNodeVO {
  readonly categoryId: string;
  readonly parentId: string;
  readonly code: string;
  readonly name: string;
  readonly nameI18n?: Record<string, string> | null;
  readonly sort: number;
  readonly status: number;
  readonly children: PortalDocTreeNodeVO[];
  readonly docs: PortalDocTreeItemVO[];
}

/** 7. GET /portal/downloads */
export interface PortalDownloadVO {
  readonly id: string;
  readonly categoryId: string | null;
  readonly categoryCode: string | null;
  readonly categoryName: string | null;
  readonly title: string;
  readonly summary: string | null;
  readonly coverUrl: string | null;
  readonly fileName: string;
  readonly fileExt: string;
  readonly fileSize: number | string;
  readonly versionLabel: string | null;
  readonly sort: number;
  readonly downloadCount: number | string;
  readonly updateTime: string | null;
}

/** 8. GET /portal/downloads/{id}/url */
export interface PortalDownloadUrlVO {
  readonly id: string;
  readonly url: string;
  readonly fileName: string;
  readonly fileExt: string;
  readonly fileSize: number | string;
  readonly downloadCount: number | string;
  readonly presigned: boolean;
  readonly expiresInSeconds: number | string;
}

/** 9. GET /portal/search */
export interface PortalSearchHitVO {
  readonly id: string;
  readonly entryType: PortalEntryType | string;
  readonly categoryId: string | null;
  readonly categoryName: string | null;
  readonly slug: string;
  readonly localeCode: string;
  readonly title: string;
  readonly snippet: string | null;
  readonly coverUrl: string | null;
  readonly publishTime: string | null;
}

export interface PortalSitemapEntryItemVO {
  readonly entryType: PortalEntryType | string;
  readonly slug: string;
  readonly availableLocales: string[];
  readonly updateTime: string | null;
}

/** 10. GET /portal/sitemap-data */
export interface PortalSitemapDataVO {
  readonly primaryDomain: string | null;
  readonly defaultLocale: string;
  readonly enabledLocales: string[];
  readonly entries: PortalSitemapEntryItemVO[];
}

/** 11. GET /portal/captcha */
export interface PortalCaptchaVO {
  readonly captchaKey: string;
  readonly imageBase64: string;
  readonly expireSeconds: number | string;
}

/** 12. POST /portal/leads 请求载荷 */
export interface PortalLeadSubmitRequest {
  readonly leadType?: PortalLeadType | string;
  readonly productSlug?: string | null;
  readonly contactName: string;
  readonly companyName: string;
  readonly phone?: string | null;
  readonly email?: string | null;
  readonly requirement?: string | null;
  readonly sourcePage?: string | null;
  readonly sourceLocale?: string | null;
  readonly utmSource?: string | null;
  readonly utmMedium?: string | null;
  readonly utmCampaign?: string | null;
  readonly websiteTrap?: string | null;
  readonly captchaKey?: string | null;
  readonly captchaCode?: string | null;
}

/** 12. POST /portal/leads 响应载荷 */
export interface PortalLeadSubmitVO {
  readonly leadId: string;
  readonly createdAt: string;
}

/** GET /public/ext/i18n/bundle 弱联动语言包 */
export interface I18nBundleVO {
  readonly locale: string;
  readonly defaultLocale: string;
  readonly tenantId: string | null;
  readonly etag: string | null;
  readonly messages: Record<string, string>;
}

/** 查询参数类型 */
export interface PortalEntriesQuery {
  readonly entryType?: string;
  readonly categoryId?: string;
  readonly categoryCode?: string;
  readonly featured?: boolean;
  readonly keyword?: string;
  readonly current?: number;
  readonly size?: number;
}

export interface PortalDownloadsQuery {
  readonly categoryId?: string;
  readonly categoryCode?: string;
  readonly keyword?: string;
  readonly current?: number;
  readonly size?: number;
}

export interface PortalSearchQuery {
  readonly keyword: string;
  readonly entryType?: string;
  readonly current?: number;
  readonly size?: number;
}
