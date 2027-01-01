import type express from 'express';

/**
 * 门户边缘主机名、站点编码归一化与授信代理元数据解析器。
 * 规则与后端 PortalUrlAndDomainValidator 及 PortalHostExtractor 严格 1:1 对齐，
 * 并强制确立 Site Host Key 的 host:<normalizedHost> 与 site:<siteCode> 二选一互斥不变量。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const SITE_CODE_REGEX = /^[a-z0-9][a-z0-9_-]{1,31}$/;

export interface TrustedRequestMeta {
  /** 物理对端直连 IP */
  readonly remoteAddress: string;
  /** 物理对端是否命中 PORTAL_TRUST_PROXY 授信边界 */
  readonly trustedPeer: boolean;
  /** 经信任边界裁决并归一化后的外网主机名（非法或缺失为 null） */
  readonly incomingHost: string | null;
  /** 经信任边界裁决后的规范外网协议（http 或 https） */
  readonly incomingProto: 'http' | 'https';
  /** 应向后端上游透传的 X-Forwarded-For 链 */
  readonly forwardedFor: string | null;
  /** 经信任边界裁决后的真实访客客户端 IP */
  readonly clientIp: string | null;
}

export type PortalHostKeyResolution =
  | {
      readonly mode: 'site';
      /** 三维缓存隔离键：site:<siteCode> */
      readonly siteHostKey: string;
      readonly siteCode: string;
      /** 兜底编码模式下刻意省略 X-Portal-Host，彻底阻断已绑域名劫持 */
      readonly portalHost: null;
    }
  | {
      readonly mode: 'host';
      /** 三维缓存隔离键：host:<normalizedHost> */
      readonly siteHostKey: string;
      readonly siteCode: null;
      readonly portalHost: string | null;
    };

type TrustProxyFn = (addr: string, hopIndex: number) => boolean;

function firstHeaderValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

function stripIpv4MappedPrefix(addr: string): string {
  const trimmed = addr.trim();
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice('::ffff:'.length);
  }
  return trimmed;
}

/**
 * 规范化外部请求主机名（取逗号首项、去空白、小写、剥离合法纯数字端口与尾点）；
 * 含控制字符、空白、路径符或 IPv6 方括号字面量时返回 null。
 */
export function normalizeIncomingHost(rawHost: string | undefined | null): string | null {
  if (!rawHost) return null;
  let candidate = rawHost.trim();
  const commaIdx = candidate.indexOf(',');
  if (commaIdx >= 0) {
    candidate = candidate.slice(0, commaIdx).trim();
  }
  if (
    !candidate ||
    candidate.includes('/') ||
    candidate.includes('\\') ||
    candidate.includes('?') ||
    candidate.includes('#') ||
    candidate.includes('@') ||
    // eslint-disable-next-line no-control-regex
    /[\s\u0000-\u001F\u007F]/.test(candidate)
  ) {
    return null;
  }
  if (candidate.startsWith('[') || candidate.includes(']')) {
    return null;
  }
  // 先剥离 FQDN 尾点（兼容 www.acme.com:8443. 与 www.acme.com.），再剥离合法纯数字端口
  while (candidate.endsWith('.')) {
    candidate = candidate.slice(0, -1);
  }
  const colonIdx = candidate.indexOf(':');
  if (colonIdx >= 0) {
    const portPart = candidate.slice(colonIdx + 1);
    if (!portPart || !/^\d+$/.test(portPart)) {
      return null;
    }
    candidate = candidate.slice(0, colonIdx);
  }
  while (candidate.endsWith('.')) {
    candidate = candidate.slice(0, -1);
  }
  const lower = candidate.toLowerCase();
  if (!lower || lower.length > 253) {
    return null;
  }
  return lower;
}

/**
 * 规范化可选兜底站点编码（2~32 位小写字母、数字、下划线或连字符，以字母或数字开头）。
 */
export function normalizeOptionalSiteCode(rawSiteCode: string | undefined | null): string | null {
  if (!rawSiteCode) return null;
  const normalized = rawSiteCode.trim().toLowerCase();
  return SITE_CODE_REGEX.test(normalized) ? normalized : null;
}

/**
 * 基于 Express 编译的 `trust proxy fn` 裁决当前入站请求的可信主机名、协议与真实客户端 IP。
 * 非授信公网直连一律物理忽略客户端伪造的 X-Forwarded-* 头。
 */
export function resolveTrustedRequestMeta(req: express.Request): TrustedRequestMeta {
  const rawRemote = req.socket?.remoteAddress || '';
  const remoteAddress = stripIpv4MappedPrefix(rawRemote);
  const trustProxyFn = req.app?.get('trust proxy fn') as TrustProxyFn | undefined;
  const trustedPeer = Boolean(remoteAddress && typeof trustProxyFn === 'function' && trustProxyFn(rawRemote, 0));

  const rawHostHeader = firstHeaderValue(req.headers.host);
  const rawForwardedHost = firstHeaderValue(req.headers['x-forwarded-host']);
  const rawForwardedProto = firstHeaderValue(req.headers['x-forwarded-proto']);
  const rawForwardedFor = firstHeaderValue(req.headers['x-forwarded-for']);

  const incomingHost = trustedPeer
    ? normalizeIncomingHost(rawForwardedHost) ?? normalizeIncomingHost(rawHostHeader)
    : normalizeIncomingHost(rawHostHeader);

  let incomingProto: 'http' | 'https' = req.protocol === 'https' ? 'https' : 'http';
  if (trustedPeer && rawForwardedProto) {
    const firstProto = rawForwardedProto.split(',')[0]?.trim().toLowerCase();
    if (firstProto === 'https' || firstProto === 'http') {
      incomingProto = firstProto;
    }
  }

  let forwardedFor: string | null = remoteAddress || null;
  let clientIp: string | null = remoteAddress || null;

  if (trustedPeer && rawForwardedFor?.trim()) {
    const cleanChain = rawForwardedFor
      .split(',')
      .map((item) => stripIpv4MappedPrefix(item))
      .filter((item) => item.length > 0 && !/[\r\n]/.test(item));
    if (cleanChain.length > 0) {
      clientIp = cleanChain[0] ?? clientIp;
      forwardedFor = remoteAddress ? [...cleanChain, remoteAddress].join(', ') : cleanChain.join(', ');
    }
  }

  return {
    remoteAddress,
    trustedPeer,
    incomingHost,
    incomingProto,
    forwardedFor,
    clientIp,
  };
}

/**
 * 按严格二选一互斥规则解析 Site Host Key 与回源请求头策略：
 * - 存在合法 siteCode 时锁定 site:<siteCode>，刻意不发 X-Portal-Host；
 * - 否则锁定 host:<normalizedHost>，仅发 X-Portal-Host 且不发 X-Portal-Site-Code。
 */
export function resolveSiteHostKey(params: {
  readonly siteCode?: string | null;
  readonly incomingHost?: string | null;
}): PortalHostKeyResolution {
  const validSiteCode = normalizeOptionalSiteCode(params.siteCode);
  if (validSiteCode) {
    return {
      mode: 'site',
      siteHostKey: `site:${validSiteCode}`,
      siteCode: validSiteCode,
      portalHost: null,
    };
  }
  const validHost = normalizeIncomingHost(params.incomingHost);
  return {
    mode: 'host',
    siteHostKey: `host:${validHost ?? 'unknown'}`,
    siteCode: null,
    portalHost: validHost,
  };
}
