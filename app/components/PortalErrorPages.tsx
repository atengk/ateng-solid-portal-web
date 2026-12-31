import { AlertTriangle, ArrowLeft, ExternalLink, RefreshCw, ShieldAlert, Wrench } from 'lucide-react';
import { isRouteErrorResponse, Link, useLocation } from 'react-router';
import type { PortalBootstrapVO } from '~/api/types';
import { BRAND_CONFIG } from '~/config/brand';
import { getBuiltinPortalMessages, translatePortal, type PortalUiMessages } from '~/lib/i18n';
import { portalHref, type RouteScope } from '~/lib/route-scope';
import { BrandMark } from './BrandMark';
import { buildLiveUrlWithoutPreviewToken, PortalShell } from './PortalShell';

/**
 * 门户全错码分层防泄漏降级视图（404 / 403 / 503）：
 * - neutral-404（131001/131003/131004）：严格中性静态 404，绝不渲染平台默认站 0 品牌、导航或备案；
 * - site-404（131010/131019 或有效站点下未知子路径）：套用当前站点 Runtime Site Brand 页壳 + 回首页；
 * - preview-403（131018）：预览令牌无效/过期/不匹配引导页，提供一键移除 previewToken 访问线上正式版；
 * - maintenance-503（131002）：Static Fallback Brand 站点维护中专属页（Retry-After: 300）；
 * - unavailable-503（ext-portal 关闭或上游故障）：Static Fallback Brand 服务暂不可用兜底页（Retry-After: 60）。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export type PortalErrorKind =
  | 'neutral-404'
  | 'site-404'
  | 'preview-403'
  | 'maintenance-503'
  | 'unavailable-503';

export interface PortalErrorPayload {
  readonly kind: PortalErrorKind;
  readonly code: number;
  readonly neutral: boolean;
  readonly message?: string;
  readonly traceId?: string;
  readonly retryAfterSeconds?: number;
  /** 仅在已确认站点有效且需套用站点页壳展示 404/403 时携带，严禁在中性 404 传入 */
  readonly bootstrap?: PortalBootstrapVO;
  readonly scope?: RouteScope;
  readonly messages?: PortalUiMessages;
}

export interface PortalErrorLayoutContext {
  readonly bootstrap: PortalBootstrapVO;
  readonly scope: RouteScope;
  readonly messages: PortalUiMessages;
}

function isPortalErrorPayload(value: unknown): value is PortalErrorPayload {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Partial<PortalErrorPayload>;
  return (
    candidate.kind === 'neutral-404' ||
    candidate.kind === 'site-404' ||
    candidate.kind === 'preview-403' ||
    candidate.kind === 'maintenance-503' ||
    candidate.kind === 'unavailable-503'
  );
}

/** 从 React Router 错误对象中规范化提取门户错误负载 */
export function resolvePortalErrorPayload(
  error: unknown,
  layoutContext?: PortalErrorLayoutContext,
): PortalErrorPayload {
  if (isRouteErrorResponse(error)) {
    if (isPortalErrorPayload(error.data)) {
      return error.data;
    }

    if (error.status === 403) {
      return {
        kind: 'preview-403',
        code: 403,
        neutral: !layoutContext,
        message: error.statusText || undefined,
      };
    }

    if (error.status === 404) {
      return {
        kind: layoutContext ? 'site-404' : 'neutral-404',
        code: 404,
        neutral: !layoutContext,
        message: error.statusText || undefined,
      };
    }

    return {
      kind: 'unavailable-503',
      code: error.status || 503,
      neutral: true,
      retryAfterSeconds: 60,
      message: error.statusText || undefined,
    };
  }

  return {
    kind: 'unavailable-503',
    code: 503,
    neutral: true,
    retryAfterSeconds: 60,
  };
}

function handleReloadPage(): void {
  if (typeof window !== 'undefined') {
    window.location.reload();
  }
}

export interface PortalErrorViewProps {
  readonly error: unknown;
  readonly layoutContext?: PortalErrorLayoutContext;
}

export function PortalErrorView({ error, layoutContext }: PortalErrorViewProps) {
  const location = useLocation();
  const payload = resolvePortalErrorPayload(error, layoutContext);

  const effectiveBootstrap = payload.neutral
    ? undefined
    : (payload.bootstrap ?? layoutContext?.bootstrap);
  const effectiveScope: RouteScope = payload.scope ??
    layoutContext?.scope ?? { siteCode: null, locale: null };
  const effectiveMessages: Readonly<PortalUiMessages> =
    payload.messages ??
    layoutContext?.messages ??
    getBuiltinPortalMessages(effectiveBootstrap?.currentLocale);

  // 1. 中性静态 404（严禁渲染平台默认站 0 或任何静态品牌、导航与备案信息）
  if (payload.kind === 'neutral-404' || (payload.kind === 'site-404' && !effectiveBootstrap)) {
    return (
      <main
        data-portal-error="neutral-404"
        className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center px-6 py-16 text-center"
      >
        <p className="font-mono text-sm font-semibold tracking-widest text-portal-text-muted">404</p>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-portal-text-primary">
          页面不存在或站点暂不可访问
        </h1>
        <p className="mt-3 text-sm leading-6 text-portal-text-secondary">
          请核对访问域名与路径是否正确。当前站点未绑定、已停用或所请求的语种暂未开放。
        </p>
      </main>
    );
  }

  // 2. 有效站点壳 404（131010 / 131019 或有效站点下未知子路径）
  if (payload.kind === 'site-404' && effectiveBootstrap) {
    const homeHref = portalHref(effectiveScope, '/', {
      defaultLocale: effectiveBootstrap.defaultLocale,
    });
    const title = translatePortal(
      effectiveMessages,
      'portal.error.notFoundTitle',
      '页面不存在或暂不可访问',
    );
    const desc = translatePortal(
      effectiveMessages,
      'portal.error.notFoundDesc',
      '请检查访问域名与路径是否正确，或返回站点首页继续浏览。',
    );
    const backHomeLabel = translatePortal(effectiveMessages, 'portal.action.backHome', '返回首页');

    return (
      <PortalShell
        bootstrap={effectiveBootstrap}
        scope={effectiveScope}
        messages={effectiveMessages}
        previewMode={false}
        applyBrandStyle
      >
        <section
          data-portal-error="site-404"
          className="mx-auto flex max-w-xl flex-col items-center justify-center py-16 text-center"
        >
          <p className="font-mono text-sm font-semibold tracking-widest text-portal-primary">404</p>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight text-portal-text-primary sm:text-3xl">
            {title}
          </h1>
          <p className="mt-3 text-sm leading-6 text-portal-text-secondary">{desc}</p>
          <div className="mt-8">
            <Link
              to={homeHref}
              className="inline-flex items-center gap-2 rounded-md bg-portal-primary px-4 py-2.5 text-sm font-medium text-portal-primary-ink transition-colors hover:bg-portal-primary-hover"
            >
              <ArrowLeft aria-hidden="true" className="h-4 w-4" />
              <span>{backHomeLabel}</span>
            </Link>
          </div>
        </section>
      </PortalShell>
    );
  }

  // 3. 403 草稿预览令牌失效 / 过期 / 目标不匹配引导页（支持一键移除 previewToken 直达线上版）
  if (payload.kind === 'preview-403') {
    const liveHref = buildLiveUrlWithoutPreviewToken(location.pathname, location.search);
    const title = translatePortal(
      effectiveMessages,
      'portal.error.previewExpiredTitle',
      '草稿预览令牌无效或已过期',
    );
    const desc = translatePortal(
      effectiveMessages,
      'portal.error.previewExpiredDesc',
      '请返回管理后台重新生成预览链接，或点击下方按钮访问线上正式页面。',
    );
    const visitLiveLabel = translatePortal(
      effectiveMessages,
      'portal.action.visitLive',
      '访问线上正式版',
    );

    const card = (
      <section
        data-portal-error="preview-403"
        className="mx-auto flex max-w-lg flex-col items-center justify-center py-16 text-center"
      >
        <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-portal-border bg-portal-warning-soft text-portal-warning">
          <ShieldAlert aria-hidden="true" className="h-6 w-6" />
        </div>
        <p className="mt-4 font-mono text-xs font-semibold tracking-widest text-portal-warning">
          403 · PREVIEW EXPIRED
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-portal-text-primary">
          {title}
        </h1>
        <p className="mt-3 text-sm leading-6 text-portal-text-secondary">{desc}</p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link
            to={liveHref}
            reloadDocument
            className="inline-flex items-center gap-2 rounded-md bg-portal-primary px-4 py-2.5 text-sm font-medium text-portal-primary-ink transition-colors hover:bg-portal-primary-hover"
          >
            <ExternalLink aria-hidden="true" className="h-4 w-4" />
            <span>{visitLiveLabel}</span>
          </Link>
        </div>
      </section>
    );

    if (effectiveBootstrap) {
      return (
        <PortalShell
          bootstrap={effectiveBootstrap}
          scope={effectiveScope}
          messages={effectiveMessages}
          previewMode={false}
        >
          {card}
        </PortalShell>
      );
    }

    return (
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center px-6">
        {card}
      </main>
    );
  }

  // 4. 503 站点维护中专属页（Static Fallback Brand + Retry-After: 300）
  if (payload.kind === 'maintenance-503') {
    const title = translatePortal(
      effectiveMessages,
      'portal.error.maintenanceTitle',
      '站点正在维护升级中',
    );
    const desc = translatePortal(
      effectiveMessages,
      'portal.error.maintenanceDesc',
      '我们正在进行例行升级维护，请稍后再试。',
    );
    const retryLabel = translatePortal(effectiveMessages, 'portal.action.retry', '刷新重试');

    return (
      <main
        data-portal-error="maintenance-503"
        className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center px-6 py-16 text-center"
      >
        <div className="inline-flex items-center gap-2.5">
          <BrandMark forceStaticFallback siteName={BRAND_CONFIG.shortName} />
          <span className="text-base font-semibold text-portal-text-primary">
            {BRAND_CONFIG.shortName}
          </span>
        </div>
        <div className="mt-8 inline-flex h-12 w-12 items-center justify-center rounded-xl border border-portal-border bg-portal-primary-soft text-portal-primary">
          <Wrench aria-hidden="true" className="h-6 w-6" />
        </div>
        <p className="mt-4 font-mono text-xs font-semibold tracking-widest text-portal-primary">
          503 · MAINTENANCE
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-portal-text-primary">
          {title}
        </h1>
        <p className="mt-3 text-sm leading-6 text-portal-text-secondary">{desc}</p>
        <p className="mt-2 font-mono text-xs text-portal-text-muted">
          预计恢复重试间隔：{payload.retryAfterSeconds ?? 300}s
        </p>
        <div className="mt-8">
          <button
            type="button"
            onClick={handleReloadPage}
            className="inline-flex items-center gap-2 rounded-md border border-portal-border bg-portal-surface px-4 py-2.5 text-sm font-medium text-portal-text-primary transition-colors hover:border-portal-border-strong hover:bg-portal-hover"
          >
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
            <span>{retryLabel}</span>
          </button>
        </div>
        <p className="mt-12 text-xs text-portal-text-muted">{BRAND_CONFIG.footerText}</p>
      </main>
    );
  }

  // 5. 503 服务暂时不可用兜底页（ext-portal 关闭或上游超时/5xx/断连 · Static Fallback Brand）
  const title = translatePortal(
    effectiveMessages,
    'portal.error.unavailableTitle',
    '服务暂时不可用',
  );
  const desc = translatePortal(
    effectiveMessages,
    'portal.error.unavailableDesc',
    '门户内容服务正在启动或短暂波动，请稍后刷新重试。',
  );
  const retryLabel = translatePortal(effectiveMessages, 'portal.action.retry', '刷新重试');

  return (
    <main
      data-portal-error="unavailable-503"
      className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center px-6 py-16 text-center"
    >
      <div className="inline-flex items-center gap-2.5">
        <BrandMark forceStaticFallback siteName={BRAND_CONFIG.shortName} />
        <span className="text-base font-semibold text-portal-text-primary">
          {BRAND_CONFIG.shortName}
        </span>
      </div>
      <div className="mt-8 inline-flex h-12 w-12 items-center justify-center rounded-xl border border-portal-border bg-portal-danger-soft text-portal-danger">
        <AlertTriangle aria-hidden="true" className="h-6 w-6" />
      </div>
      <p className="mt-4 font-mono text-xs font-semibold tracking-widest text-portal-danger">
        503 · SERVICE UNAVAILABLE
      </p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-portal-text-primary">
        {title}
      </h1>
      <p className="mt-3 text-sm leading-6 text-portal-text-secondary">{desc}</p>
      <div className="mt-8">
        <button
          type="button"
          onClick={handleReloadPage}
          className="inline-flex items-center gap-2 rounded-md bg-portal-primary px-4 py-2.5 text-sm font-medium text-portal-primary-ink transition-colors hover:bg-portal-primary-hover"
        >
          <RefreshCw aria-hidden="true" className="h-4 w-4" />
          <span>{retryLabel}</span>
        </button>
      </div>
      <p className="mt-12 text-xs text-portal-text-muted">{BRAND_CONFIG.footerText}</p>
    </main>
  );
}
