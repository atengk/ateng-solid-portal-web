/**
 * 门户 SSR 服务端运行期配置解析器（严禁向浏览器客户端暴露任何服务端机密变量）。
 * 端口优先级：CLI --port/-p -> PORT -> VITE_PORT -> 28004（容器运行期默认 PORT=8080）。
 * 上游地址优先级：API_UPSTREAM -> PORTAL_API_UPSTREAM -> VITE_PROXY_TARGET -> http://127.0.0.1:28100。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export type TrustProxySetting = boolean | number | string;

export interface PortalServerConfig {
  /** 是否处于生产运行模式 */
  readonly isProduction: boolean;
  /** 监听主机地址（本地默认 127.0.0.1，生产/容器默认 0.0.0.0） */
  readonly host: string;
  /** 监听端口号（ADR-0009 默认 28004，容器内默认 8080） */
  readonly port: number;
  /** 后端公开门户服务上游基址（末尾无斜杠） */
  readonly apiUpstream: string;
  /** Express 入口反代信任策略（默认收紧为 loopback） */
  readonly trustProxy: TrustProxySetting;
  /** SSR 三维进程缓存 TTL（毫秒；生产默认 30000，开发默认 0） */
  readonly cacheTtlMs: number;
  /** SSR 三维进程缓存最大条目上限（默认 1000） */
  readonly cacheMaxEntries: number;
  /** 上游通用接口请求超时（毫秒，默认 5000） */
  readonly upstreamTimeoutMs: number;
  /** ext-i18n 弱联动拉取超时（毫秒，默认 1500） */
  readonly i18nTimeoutMs: number;
  /** 可选静态兜底公网基址（仅后端站点未配 primaryDomain 时使用，严禁反射 Host） */
  readonly publicOrigin: string;
  /** 可选生产 CSP img-src 额外允许的精确来源列表（默认空数组，仅用于受控 HTTP 图床场景） */
  readonly cspImgOrigins: readonly string[];
}

const DEFAULT_PORT = 28004;
const DEFAULT_API_UPSTREAM = 'http://127.0.0.1:28100';
const DEFAULT_CACHE_TTL_PROD_MS = 30_000;
const DEFAULT_CACHE_MAX_ENTRIES = 1000;
const DEFAULT_UPSTREAM_TIMEOUT_MS = 5000;
const DEFAULT_I18N_TIMEOUT_MS = 1500;

function extractCliOption(
  argv: readonly string[],
  names: readonly string[],
  options: { readonly allowFlagValue?: string } = {},
): string | undefined {
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token) continue;
    for (const name of names) {
      if (token === name) {
        const next = argv[index + 1];
        if (!next || next.startsWith('-')) {
          return options.allowFlagValue;
        }
        return next;
      }
      if (token.startsWith(`${name}=`)) {
        return token.slice(name.length + 1);
      }
    }
  }
  return undefined;
}

function parsePositiveInt(raw: string | undefined, fallback: number, min = 1, max = Number.MAX_SAFE_INTEGER): number {
  if (!raw || !raw.trim()) return fallback;
  const parsed = Number(raw.trim());
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    return fallback;
  }
  return parsed;
}

function parseNonNegativeInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined || !raw.trim()) return fallback;
  const parsed = Number(raw.trim());
  if (!Number.isInteger(parsed) || parsed < 0) {
    return fallback;
  }
  return parsed;
}

/**
 * 解析 Express `trust proxy` 策略：默认收紧为 `loopback`，兼容布尔、代理跳数与 CIDR 列表。
 */
export function parseTrustProxySetting(raw: string | undefined): TrustProxySetting {
  const trimmed = raw?.trim();
  if (!trimmed) return 'loopback';
  const lower = trimmed.toLowerCase();
  if (lower === 'false' || lower === '0' || lower === 'off') return false;
  if (lower === 'true' || lower === 'on') return true;
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed);
  }
  return trimmed;
}

function normalizeUpstreamOrigin(raw: string | undefined): string {
  const candidate = raw?.trim() || DEFAULT_API_UPSTREAM;
  return candidate.replace(/\/+$/, '');
}

/**
 * 解析并严格校验可选生产 CSP img-src 额外来源列表（逗号或空白分隔）：
 * 仅保留合法 http(s):// 的规范化 Origin，自动丢弃通配符、非法协议或含分隔符的脏值以防 CSP 注入。
 */
export function parseCspImgOrigins(raw: string | undefined): readonly string[] {
  if (!raw || !raw.trim()) return [];
  const unique = new Set<string>();
  for (const token of raw.split(/[\s,]+/)) {
    const trimmed = token.trim();
    if (!trimmed || trimmed.includes(';') || trimmed.includes('*')) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      if (parsed.username || parsed.password) continue;
      unique.add(parsed.origin);
    } catch {
      // 忽略无法解析的非法来源项
    }
  }
  return Array.from(unique);
}

/**
 * 按确定性优先级解析服务端运行期配置。
 */
export function parseServerRuntimeConfig(
  argv: readonly string[] = [],
  env: Record<string, string | undefined> = process.env,
): PortalServerConfig {
  const isProduction = env.NODE_ENV === 'production' || argv.includes('--production');
  const cliPort = extractCliOption(argv, ['--port', '-p']);
  const cliHost = extractCliOption(argv, ['--host'], { allowFlagValue: '0.0.0.0' });

  const port = parsePositiveInt(cliPort ?? env.PORT ?? env.VITE_PORT, DEFAULT_PORT, 1, 65535);
  const host =
    cliHost?.trim() ||
    env.HOST?.trim() ||
    env.HOSTNAME?.trim() ||
    (isProduction ? '0.0.0.0' : '127.0.0.1');

  const apiUpstream = normalizeUpstreamOrigin(
    env.API_UPSTREAM || env.PORTAL_API_UPSTREAM || env.VITE_PROXY_TARGET,
  );

  return {
    isProduction,
    host,
    port,
    apiUpstream,
    trustProxy: parseTrustProxySetting(env.PORTAL_TRUST_PROXY),
    cacheTtlMs: parseNonNegativeInt(
      env.PORTAL_CACHE_TTL_MS,
      isProduction ? DEFAULT_CACHE_TTL_PROD_MS : 0,
    ),
    cacheMaxEntries: parsePositiveInt(env.PORTAL_CACHE_MAX_ENTRIES, DEFAULT_CACHE_MAX_ENTRIES, 10, 100_000),
    upstreamTimeoutMs: parsePositiveInt(env.PORTAL_UPSTREAM_TIMEOUT_MS, DEFAULT_UPSTREAM_TIMEOUT_MS, 200, 60_000),
    i18nTimeoutMs: parsePositiveInt(env.PORTAL_I18N_TIMEOUT_MS, DEFAULT_I18N_TIMEOUT_MS, 100, 15_000),
    publicOrigin: env.PORTAL_PUBLIC_ORIGIN?.trim().replace(/\/+$/, '') || '',
    cspImgOrigins: parseCspImgOrigins(env.PORTAL_CSP_IMG_ORIGINS),
  };
}
