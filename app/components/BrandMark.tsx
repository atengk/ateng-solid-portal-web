import { clsx } from 'clsx';
import { BRAND_CONFIG } from '~/config/brand';
import { sanitizeSafeUrl } from '~/lib/safe-hast';

/**
 * 门户品牌视觉标识组件（三阶精密基座默认矢量标 + 运行态浅/暗双 Logo 自适应）：
 * - 当站点配置 logoUrl / darkLogoUrl 时经 sanitizeSafeUrl 校验后输出双态 <img>，
 *   通过纯 CSS color-scheme / data-theme 切换显隐，消除首屏水合闪烁；
 * - 未配置动态 Logo 时回落统一的三阶精密基座矢量主标（继承 currentColor）。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export interface BrandMarkProps {
  /** 运行态浅色模式 Logo 地址 */
  readonly logoUrl?: string | null;
  /** 运行态深色模式 Logo 地址 */
  readonly darkLogoUrl?: string | null;
  /** 站点显示名称（用于 alt 辅助文本） */
  readonly siteName?: string | null;
  /** 是否强制仅用静态兜底矢量标（用于 503 静态兜底页） */
  readonly forceStaticFallback?: boolean;
  /** 自定义尺寸类名 */
  readonly className?: string;
}

export function BrandMark({
  logoUrl,
  darkLogoUrl,
  siteName,
  forceStaticFallback = false,
  className,
}: BrandMarkProps) {
  const safeLightLogo = forceStaticFallback ? null : sanitizeSafeUrl(logoUrl, 'src');
  const safeDarkLogo = forceStaticFallback ? null : sanitizeSafeUrl(darkLogoUrl, 'src');
  const altText = siteName?.trim() || BRAND_CONFIG.shortName;

  if (safeLightLogo && safeDarkLogo) {
    return (
      <span className={clsx('inline-flex shrink-0 items-center', className)}>
        <img
          src={safeLightLogo}
          alt={altText}
          className="portal-logo-light h-7 w-auto max-w-[140px] object-contain"
          decoding="async"
        />
        <img
          src={safeDarkLogo}
          alt={altText}
          className="portal-logo-dark h-7 w-auto max-w-[140px] object-contain"
          decoding="async"
        />
      </span>
    );
  }

  if (safeLightLogo || safeDarkLogo) {
    return (
      <img
        src={safeLightLogo ?? safeDarkLogo ?? ''}
        alt={altText}
        className={clsx('h-7 w-auto max-w-[140px] shrink-0 object-contain', className)}
        decoding="async"
      />
    );
  }

  if (!forceStaticFallback && BRAND_CONFIG.markMode === 'custom') {
    const safeCustom = sanitizeSafeUrl(BRAND_CONFIG.customLogoSrc, 'src');
    if (safeCustom) {
      return (
        <img
          src={safeCustom}
          alt={altText}
          className={clsx('h-7 w-auto max-w-[140px] shrink-0 object-contain', className)}
          decoding="async"
        />
      );
    }
  }

  if (BRAND_CONFIG.markMode === 'monogram') {
    const initial = altText.slice(0, 1).toUpperCase();
    return (
      <span
        aria-hidden="true"
        className={clsx(
          'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-portal-primary text-xs font-bold text-portal-primary-ink',
          className,
        )}
      >
        {initial}
      </span>
    );
  }

  // 默认三阶精密基座矢量主标（Precision Slate & Cobalt）
  return (
    <svg
      aria-hidden="true"
      className={clsx('h-7 w-7 shrink-0 text-portal-primary', className)}
      viewBox="0 0 32 32"
      fill="none"
    >
      <path d="M11 5H24L21 10H8L11 5Z" fill="currentColor" />
      <path d="M9 13.5H26L23 18.5H6L9 13.5Z" fill="currentColor" fillOpacity="0.8" />
      <path d="M7 22H28L25 27H4L7 22Z" fill="currentColor" fillOpacity="0.62" />
    </svg>
  );
}
