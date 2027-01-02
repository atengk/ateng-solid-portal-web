import crypto from 'node:crypto';
import type { Response } from 'express';

/**
 * 门户边缘 HTTP 安全响应头与每请求 CSPRNG CSP Nonce 工具。
 * 生产态强制启用基于每请求 nonce 的严格脚本白名单，彻底封禁内联事件处理器与未授权脚本注入。
 *
 * @author Ateng
 * @since 2027-01-01
 */

/**
 * 生成 16 字节密码学安全的随机 Base64 Nonce。
 */
export function generateCspNonce(): string {
  return crypto.randomBytes(16).toString('base64');
}

/**
 * 构造内容安全策略（CSP）响应头值。
 * 开发态按需放行 Vite HMR 模块与 WebSocket；生产态严格收敛至同源脚本与每请求 nonce，
 * 仅允许通过受控精确来源列表向 img-src 追加可信图片源（默认空，零放宽全局 http:）。
 */
export function buildContentSecurityPolicy(
  nonce: string,
  isProduction: boolean,
  extraImgOrigins: readonly string[] = [],
): string {
  if (isProduction) {
    const imgSources = ["'self'", 'data:', 'https:', ...extraImgOrigins].join(' ');
    return [
      "default-src 'self'",
      `script-src 'self' 'nonce-${nonce}'`,
      "style-src 'self' 'unsafe-inline'",
      `img-src ${imgSources}`,
      "font-src 'self' data:",
      "connect-src 'self'",
      "frame-ancestors 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "form-action 'self'",
    ].join('; ');
  }

  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'unsafe-inline'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https: http:",
    "font-src 'self' data:",
    "connect-src 'self' ws: wss: http: https:",
    "frame-ancestors 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self'",
  ].join('; ');
}

/**
 * 为响应写入全套基础安全头与内容安全策略。
 */
export function applySecurityHeaders(
  res: Response,
  nonce: string,
  isProduction: boolean,
  extraImgOrigins: readonly string[] = [],
): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Content-Security-Policy',
    buildContentSecurityPolicy(nonce, isProduction, extraImgOrigins),
  );
}
