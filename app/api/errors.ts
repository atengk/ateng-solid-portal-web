/**
 * 门户扩展独占错误码（131001 ~ 131024）与 SSR HTTP 状态码确定性映射器。
 * 后端所有 BusinessException 均以 HTTP 200 + Result.code 返回，由本模块统一转译为语义化 PortalApiError。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export const EXT_PORTAL_ERROR_CODES = {
  SITE_NOT_FOUND: 131001,
  SITE_MAINTENANCE: 131002,
  TENANT_UNAVAILABLE: 131003,
  LOCALE_NOT_ENABLED: 131004,
  DOMAIN_INVALID_OR_OCCUPIED: 131005,
  PRIMARY_DOMAIN_DELETE_FORBIDDEN: 131006,
  BLOCK_SCHEMA_INVALID: 131007,
  CATEGORY_IN_USE: 131008,
  ENTRY_SLUG_DUPLICATE: 131009,
  ENTRY_NOT_FOUND: 131010,
  ENTRY_PUBLISH_STATE_INVALID: 131011,
  LEAD_CAPTCHA_INVALID: 131012,
  LEAD_DISABLED: 131013,
  LEAD_CONTACT_REQUIRED: 131014,
  LEAD_CONTACT_RATE_LIMITED: 131015,
  LEAD_STATE_INVALID: 131016,
  LEAD_ASSIGNEE_INVALID: 131017,
  PREVIEW_TOKEN_INVALID: 131018,
  DOWNLOAD_NOT_FOUND: 131019,
  MEDIA_TYPE_NOT_ALLOWED: 131020,
  MEDIA_SIZE_EXCEEDED: 131021,
  URL_POLICY_VIOLATED: 131022,
  NAV_CONSTRAINT_VIOLATED: 131023,
  SITE_CODE_INVALID_OR_DUPLICATE: 131024,
  /** 后端 @Idempotent 10 秒防重提交错误码 */
  IDEMPOTENT_DUPLICATE: 40003,
} as const;

export type PortalEndpointKind = 'bootstrap' | 'content' | 'other';

export class PortalApiError extends Error {
  readonly code: number;
  readonly httpStatus: number;
  readonly traceId?: string;
  readonly endpointKind: PortalEndpointKind;
  readonly retryAfterSeconds?: number;

  constructor(params: {
    readonly code: number;
    readonly httpStatus: number;
    readonly msg: string;
    readonly traceId?: string;
    readonly endpointKind?: PortalEndpointKind;
    readonly retryAfterSeconds?: number;
    readonly cause?: unknown;
  }) {
    super(params.msg, { cause: params.cause });
    this.name = 'PortalApiError';
    this.code = params.code;
    this.httpStatus = params.httpStatus;
    this.traceId = params.traceId;
    this.endpointKind = params.endpointKind ?? 'other';
    this.retryAfterSeconds = params.retryAfterSeconds;
  }
}

/**
 * 将后端业务码映射为门户 SSR 权威 HTTP 状态码：
 * - 131001 / 131003 / 131004 / 131010 / 131019 -> 404
 * - 131018 / 131013 -> 403
 * - 131002 -> 503（站点维护）
 * - 404 且位于 bootstrap 端点 -> 503（后端关闭 ext-portal 扩展）
 * - 131015 / 429 -> 429
 */
export function mapPortalCodeToHttpStatus(code: number, endpointKind: PortalEndpointKind): number {
  switch (code) {
    case EXT_PORTAL_ERROR_CODES.SITE_NOT_FOUND:
    case EXT_PORTAL_ERROR_CODES.TENANT_UNAVAILABLE:
    case EXT_PORTAL_ERROR_CODES.LOCALE_NOT_ENABLED:
    case EXT_PORTAL_ERROR_CODES.ENTRY_NOT_FOUND:
    case EXT_PORTAL_ERROR_CODES.DOWNLOAD_NOT_FOUND:
      return 404;
    case EXT_PORTAL_ERROR_CODES.PREVIEW_TOKEN_INVALID:
    case EXT_PORTAL_ERROR_CODES.LEAD_DISABLED:
    case 403:
      return 403;
    case EXT_PORTAL_ERROR_CODES.SITE_MAINTENANCE:
      return 503;
    case EXT_PORTAL_ERROR_CODES.LEAD_CONTACT_RATE_LIMITED:
    case 429:
      return 429;
    case EXT_PORTAL_ERROR_CODES.IDEMPOTENT_DUPLICATE:
      return 409;
    case 413:
      return 413;
    case 404:
      return endpointKind === 'bootstrap' ? 503 : 404;
    case 400:
    case EXT_PORTAL_ERROR_CODES.LEAD_CAPTCHA_INVALID:
    case EXT_PORTAL_ERROR_CODES.LEAD_CONTACT_REQUIRED:
      return 400;
    default:
      return code >= 500 || code <= 0 ? 503 : 400;
  }
}

/** 判断错误是否属于站点级/租户级不可用（必须渲染中性静态 404，严禁泄露租户 0 页壳） */
export function isNeutralSiteUnavailableError(error: unknown): boolean {
  if (!(error instanceof PortalApiError)) return false;
  return (
    error.code === EXT_PORTAL_ERROR_CODES.SITE_NOT_FOUND ||
    error.code === EXT_PORTAL_ERROR_CODES.TENANT_UNAVAILABLE ||
    error.code === EXT_PORTAL_ERROR_CODES.LOCALE_NOT_ENABLED
  );
}
