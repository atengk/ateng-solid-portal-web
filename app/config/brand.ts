/**
 * 门户静态兜底品牌单源配置（Static Fallback Brand）：
 * 供脚手架白标脱壳单点改写及后端不可用 / 站点维护 503 场景兜底展示；
 * 运行态多租户站点品牌（Runtime Site Brand）由后端 /portal/bootstrap 在 SSR 渲染期动态覆写。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export type BrandMarkMode = 'default' | 'monogram' | 'custom';

export interface StaticBrandConfig {
  /** 品牌简称 */
  readonly shortName: string;
  /** 官网默认标题 */
  readonly siteTitle: string;
  /** 默认 SEO 站点简介 */
  readonly metaDescription: string;
  /** 默认页脚版权说明 */
  readonly footerText: string;
  /** 客户端非敏感本地偏好存储键前缀 */
  readonly storagePrefix: string;
  /** 品牌主标展示形态（默认三阶几何标 / 首字母徽标 / 自定义图标） */
  readonly markMode: BrandMarkMode;
  /** 自定义品牌图标路径（仅 markMode === 'custom' 时生效） */
  readonly customLogoSrc: string;
  /** 静态兜底站点 Favicon 路径（兼容 .svg/.png/.webp/.ico，站点未配置或 503 降级时回落） */
  readonly faviconSrc: string;
  /** Precision Slate & Cobalt 浅色默认主色 */
  readonly primaryColorLight: string;
  /** Precision Slate & Cobalt 深色默认主色 */
  readonly primaryColorDark: string;
}

export const BRAND_CONFIG: StaticBrandConfig = {
  shortName: 'Ateng Solid',
  siteTitle: import.meta.env.VITE_APP_TITLE || 'Ateng Solid',
  metaDescription: '面向企业官网、多租户 CMS 内容发布与商务留资的现代化 SSR 门户工作台。',
  footerText: '© 2027 Ateng Solid. All rights reserved.',
  storagePrefix: 'solid-portal',
  markMode: 'default',
  customLogoSrc: '',
  faviconSrc: '/favicon.svg',
  primaryColorLight: '#1D4ED8',
  primaryColorDark: '#3B82F6',
};
