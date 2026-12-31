import type { CSSProperties } from 'react';
import type { PortalColorMode } from '~/api/types';
import { BRAND_CONFIG } from '~/config/brand';

/**
 * 门户防闪烁三态主题与运行态 HSL 动态主色派生模块（纯同构、零服务端依赖）：
 * 1. 服务端首屏 <meta name="color-scheme"> 仅读取站点级 defaultColorMode，绝不读访客 Cookie；
 * 2. 客户端访客偏好写入 localStorage，由带 cspNonce 的极简首绘前脚本同步至 <meta> 与 html[data-theme]；
 * 3. 运行态站点主色 #RRGGBB 经确定性 HSL 算法派生浅/深双态 8 项 CSS 自定义属性，
 *    深色主色自动提亮并校验 WCAG 相对亮度对比度 >= 4.5:1（针对深色主面 #111827 与 #0B0F17）。
 *
 * @author Ateng
 * @since 2027-01-01
 */

// ---------------------------------------------------------------------------
// 1. 三态主题模式与本地持久化工具
// ---------------------------------------------------------------------------

export const PORTAL_THEME_STORAGE_KEY = `${BRAND_CONFIG.storagePrefix}:color-mode`;

export type MetaColorSchemeContent = 'light dark' | 'light' | 'dark';

/** 规范化任意主题模式输入，未知值回落为 system */
export function normalizePortalColorMode(raw: unknown): PortalColorMode {
  if (typeof raw !== 'string') {
    return 'system';
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'light' || normalized === 'dark') {
    return normalized;
  }
  return 'system';
}

/** 将三态主题模式映射为 HTML <meta name="color-scheme"> 合法 content 值 */
export function colorModeToMetaContent(mode: PortalColorMode): MetaColorSchemeContent {
  if (mode === 'light') {
    return 'light';
  }
  if (mode === 'dark') {
    return 'dark';
  }
  return 'light dark';
}

/** 安全读取客户端本地持久化主题偏好（存储受限或 SSR 环境下静默回落） */
export function readStoredColorMode(storageKey = PORTAL_THEME_STORAGE_KEY): PortalColorMode | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw === 'light' || raw === 'dark') {
      return raw;
    }
    return null;
  } catch {
    return null;
  }
}

/** 将选定主题模式同步至 <meta name="color-scheme"> 与 html[data-theme] */
export function applyColorModeToDocument(mode: PortalColorMode): void {
  if (typeof document === 'undefined') {
    return;
  }
  const metaContent = colorModeToMetaContent(mode);
  let meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (!meta && document.head) {
    meta = document.createElement('meta');
    meta.name = 'color-scheme';
    document.head.appendChild(meta);
  }
  if (meta) {
    meta.content = metaContent;
  }

  if (mode === 'light' || mode === 'dark') {
    document.documentElement.setAttribute('data-theme', mode);
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
}

const colorModeListeners = new Set<() => void>();

/** 订阅同页与跨标签页主题变更（供 React useSyncExternalStore 消费） */
export function subscribeColorMode(
  listener: () => void,
  storageKey = PORTAL_THEME_STORAGE_KEY,
): () => void {
  colorModeListeners.add(listener);
  if (typeof window === 'undefined') {
    return () => {
      colorModeListeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key !== storageKey) {
      return;
    }
    const next = normalizePortalColorMode(event.newValue);
    applyColorModeToDocument(next);
    listener();
  };
  window.addEventListener('storage', handleStorage);
  return () => {
    colorModeListeners.delete(listener);
    window.removeEventListener('storage', handleStorage);
  };
}

/**
 * 持久化并立即应用访客三态主题偏好：
 * - 先更新文档，确保即使浏览器禁用 localStorage 时本次交互依然生效；
 * - 切回 system 时删除存储键，避免隐式锁死跟随系统行为；
 * - 通知同页所有 ThemeSwitcher 订阅者保持桌面顶栏与移动抽屉状态一致。
 */
export function persistColorMode(
  mode: PortalColorMode,
  storageKey = PORTAL_THEME_STORAGE_KEY,
): void {
  applyColorModeToDocument(mode);
  if (typeof window !== 'undefined') {
    try {
      if (mode === 'system') {
        window.localStorage.removeItem(storageKey);
      } else {
        window.localStorage.setItem(storageKey, mode);
      }
    } catch {
      // 隐私模式或受限环境禁止写入存储时静默降级
    }
  }
  for (const listener of colorModeListeners) {
    listener();
  }
}

/**
 * 生成紧贴 <meta name="color-scheme"> 之后执行的极简静态防闪烁内联脚本（需配合 cspNonce）：
 * 仅在 localStorage 存在合法 'light' / 'dark' 显式覆写时同步更新，避免首次绘制闪烁；
 * 全文零 < / > / & 特殊字符，可直接作为 React 19 <script nonce={cspNonce}>{...}</script> 纯文本子项渲染。
 */
export function buildThemeInitScript(storageKey = PORTAL_THEME_STORAGE_KEY): string {
  const safeKey = storageKey.replace(/[^a-zA-Z0-9:_-]/g, '');
  return (
    `try{var m=localStorage.getItem('${safeKey}');` +
    `if(m==='light'||m==='dark'){` +
    `var el=document.querySelector('meta[name="color-scheme"]');` +
    `if(el){el.setAttribute('content',m);}` +
    `document.documentElement.setAttribute('data-theme',m);` +
    `}}catch(e){}`
  );
}

// ---------------------------------------------------------------------------
// 2. 运行态动态主色校验与确定性 HSL 浅/深双态色阶派生
// ---------------------------------------------------------------------------

const STRICT_HEX6_RE = /^#([0-9a-fA-F]{6})$/;

/** 深色主底与卡片面基准色（取较浅的卡片面 #111827 验对比度可同时覆盖更暗的 #0B0F17） */
export const DARK_SURFACE_HEX = '#111827';
export const DARK_BG_HEX = '#0B0F17';
export const LIGHT_SURFACE_HEX = '#FFFFFF';
const MIN_AA_CONTRAST_RATIO = 4.5;
const TARGET_DARK_CONTRAST_RATIO = 4.6;

export interface RgbColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface HslColor {
  /** 色相 0 ~ 360 */
  readonly h: number;
  /** 饱和度 0 ~ 100 */
  readonly s: number;
  /** 亮度 0 ~ 100 */
  readonly l: number;
}

export interface DerivedBrandPalette {
  readonly primaryLight: string;
  readonly primaryDark: string;
  readonly primaryHoverLight: string;
  readonly primaryHoverDark: string;
  readonly primarySoftLight: string;
  readonly primarySoftDark: string;
  readonly primaryBorderLight: string;
  readonly primaryBorderDark: string;
  readonly darkSurfaceContrast: number;
}

export function isValidHexColor(raw: unknown): raw is string {
  return typeof raw === 'string' && STRICT_HEX6_RE.test(raw.trim());
}

export function hexToRgb(hex: string): RgbColor {
  const normalized = hex.trim().replace(/^#/, '');
  return {
    r: Number.parseInt(normalized.slice(0, 2), 16),
    g: Number.parseInt(normalized.slice(2, 4), 16),
    b: Number.parseInt(normalized.slice(4, 6), 16),
  };
}

export function rgbToHex({ r, g, b }: RgbColor): string {
  const toHex = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function rgbToHsl({ r, g, b }: RgbColor): HslColor {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  const l = (max + min) / 2;

  let h = 0;
  let s = 0;

  if (delta !== 0) {
    s = delta / (1 - Math.abs(2 * l - 1));
    switch (max) {
      case rn:
        h = ((gn - bn) / delta) % 6;
        break;
      case gn:
        h = (bn - rn) / delta + 2;
        break;
      default:
        h = (rn - gn) / delta + 4;
        break;
    }
    h *= 60;
    if (h < 0) {
      h += 360;
    }
  }

  return {
    h: Math.round(h * 10) / 10,
    s: Math.round(s * 1000) / 10,
    l: Math.round(l * 1000) / 10,
  };
}

export function hslToRgb({ h, s, l }: HslColor): RgbColor {
  const hn = ((h % 360) + 360) % 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;

  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;

  let r1: number;
  let g1: number;
  let b1: number;

  if (hn < 60) {
    [r1, g1, b1] = [c, x, 0];
  } else if (hn < 120) {
    [r1, g1, b1] = [x, c, 0];
  } else if (hn < 180) {
    [r1, g1, b1] = [0, c, x];
  } else if (hn < 240) {
    [r1, g1, b1] = [0, x, c];
  } else if (hn < 300) {
    [r1, g1, b1] = [x, 0, c];
  } else {
    [r1, g1, b1] = [c, 0, x];
  }

  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}

/** 计算 WCAG 2.1 sRGB 相对亮度 */
export function computeRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const linearize = (channel: number) => {
    const normalized = channel / 255;
    return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

/** 计算两个 #RRGGBB 颜色之间的 WCAG 2.1 对比度（范围 1 ~ 21） */
export function computeContrastRatio(hexA: string, hexB: string): number {
  const lumA = computeRelativeLuminance(hexA);
  const lumB = computeRelativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

function formatRgba(rgb: RgbColor, alpha: number): string {
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

/**
 * 确定性 HSL 浅/深双态主色派生器：
 * - 非法或空值返回 null，由 CSS 静态 Precision Slate & Cobalt 默认色板无缝接管；
 * - 浅色主色在已满足白底 >= 4.5:1 时完整保留站点原色，过浅主色自动下调亮度保可读性；
 * - 深色主色沿同色相自动提亮，强制保证与暗底（#111827 与 #0B0F17）对比度均 >= 4.5:1。
 */
export function deriveRuntimeBrandPalette(
  themePrimaryColor: string | null | undefined,
): DerivedBrandPalette | null {
  if (!isValidHexColor(themePrimaryColor)) {
    return null;
  }

  const normalizedHex = themePrimaryColor.trim().toUpperCase();
  const baseRgb = hexToRgb(normalizedHex);
  const baseHsl = rgbToHsl(baseRgb);

  // 1. 浅色主色：优先保真原品牌色，若白底对比度不足 4.5:1 则温和降亮
  let primaryLight = normalizedHex;
  let lightL = baseHsl.l;
  if (computeContrastRatio(primaryLight, LIGHT_SURFACE_HEX) < MIN_AA_CONTRAST_RATIO) {
    for (let l = Math.min(Math.floor(baseHsl.l), 55); l >= 18; l -= 1) {
      const candidate = rgbToHex(hslToRgb({ h: baseHsl.h, s: baseHsl.s, l }));
      primaryLight = candidate;
      lightL = l;
      if (computeContrastRatio(candidate, LIGHT_SURFACE_HEX) >= MIN_AA_CONTRAST_RATIO) {
        break;
      }
    }
  }
  const lightRgb = hexToRgb(primaryLight);
  const primaryHoverLight = rgbToHex(
    hslToRgb({
      h: baseHsl.h,
      s: Math.min(100, baseHsl.s + 4),
      l: Math.max(14, lightL - 7),
    }),
  );
  const primarySoftLight = rgbToHex(
    hslToRgb({
      h: baseHsl.h,
      s: baseHsl.s > 0 ? Math.min(90, Math.max(36, baseHsl.s)) : 0,
      l: 96,
    }),
  );
  const primaryBorderLight = formatRgba(lightRgb, 0.24);

  // 2. 深色主色：同色相提亮并强制验证暗底 #111827 与 #0B0F17 对比度 >= 4.5:1
  const darkSat = baseHsl.s > 0 ? Math.min(92, Math.max(baseHsl.s, 58)) : 0;
  let darkL = Math.max(56, Math.min(82, baseHsl.l + 14));
  let primaryDark = rgbToHex(hslToRgb({ h: baseHsl.h, s: darkSat, l: darkL }));

  while (
    darkL < 94 &&
    (computeContrastRatio(primaryDark, DARK_SURFACE_HEX) < TARGET_DARK_CONTRAST_RATIO ||
      computeContrastRatio(primaryDark, DARK_BG_HEX) < TARGET_DARK_CONTRAST_RATIO)
  ) {
    darkL += 1;
    primaryDark = rgbToHex(hslToRgb({ h: baseHsl.h, s: darkSat, l: darkL }));
  }

  const darkRgb = hexToRgb(primaryDark);
  const darkHoverL = darkL <= 86 ? darkL + 6 : darkL - 6;
  const primaryHoverDark = rgbToHex(hslToRgb({ h: baseHsl.h, s: darkSat, l: darkHoverL }));
  const primarySoftDark = formatRgba(darkRgb, 0.16);
  const primaryBorderDark = formatRgba(darkRgb, 0.36);

  return {
    primaryLight,
    primaryDark,
    primaryHoverLight,
    primaryHoverDark,
    primarySoftLight,
    primarySoftDark,
    primaryBorderLight,
    primaryBorderDark,
    darkSurfaceContrast: computeContrastRatio(primaryDark, DARK_SURFACE_HEX),
  };
}

/**
 * 构建注入至 <html style={...}> 的 8 项运行态品牌自定义属性，零 dangerouslySetInnerHTML。
 */
export function buildRuntimeBrandStyle(
  themePrimaryColor: string | null | undefined,
): CSSProperties | undefined {
  const palette = deriveRuntimeBrandPalette(themePrimaryColor);
  if (!palette) {
    return undefined;
  }

  return {
    '--solid-portal-primary-light': palette.primaryLight,
    '--solid-portal-primary-dark': palette.primaryDark,
    '--solid-portal-primary-hover-light': palette.primaryHoverLight,
    '--solid-portal-primary-hover-dark': palette.primaryHoverDark,
    '--solid-portal-primary-soft-light': palette.primarySoftLight,
    '--solid-portal-primary-soft-dark': palette.primarySoftDark,
    '--solid-portal-primary-border-light': palette.primaryBorderLight,
    '--solid-portal-primary-border-dark': palette.primaryBorderDark,
  } as CSSProperties;
}
