import { createContext, type RouterContext } from 'react-router';
import type { PortalServerConfig } from '../../server/env';
import type { TrustedRequestMeta } from '../../server/host';
import type { PortalThreeDimCache } from './cache.server';

/**
 * React Router v8 服务端请求上下文键（基于 Symbol.for 锚定于 globalThis）：
 * 确保预编译入口 build/server-entry.mjs 与 SSR 构建产物 build/server/index.js、
 * 以及开发态 Vite HMR 重载间始终共享同一 Context 引用，避免跨 Bundle 查找失配。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const CSP_NONCE_SYMBOL = Symbol.for('ateng.solid.portal.context.cspNonce');
const RUNTIME_CONFIG_SYMBOL = Symbol.for('ateng.solid.portal.context.runtimeConfig');
const TRUSTED_META_SYMBOL = Symbol.for('ateng.solid.portal.context.trustedMeta');
const PORTAL_CACHE_SYMBOL = Symbol.for('ateng.solid.portal.context.portalCache');

type GlobalContextRegistry = typeof globalThis & {
  [CSP_NONCE_SYMBOL]?: RouterContext<string>;
  [RUNTIME_CONFIG_SYMBOL]?: RouterContext<PortalServerConfig | undefined>;
  [TRUSTED_META_SYMBOL]?: RouterContext<TrustedRequestMeta | undefined>;
  [PORTAL_CACHE_SYMBOL]?: RouterContext<PortalThreeDimCache | undefined>;
};

const registry = globalThis as GlobalContextRegistry;

/** 每请求唯一 CSPRNG CSP Nonce 上下文键 */
export const cspNonceContext: RouterContext<string> =
  registry[CSP_NONCE_SYMBOL] ?? (registry[CSP_NONCE_SYMBOL] = createContext<string>(''));

/** 服务端运行期配置只读上下文键 */
export const runtimeConfigContext: RouterContext<PortalServerConfig | undefined> =
  registry[RUNTIME_CONFIG_SYMBOL] ??
  (registry[RUNTIME_CONFIG_SYMBOL] = createContext<PortalServerConfig | undefined>(undefined));

/** 经 Express PORTAL_TRUST_PROXY 裁决后的可信入站请求元数据上下文键 */
export const trustedRequestMetaContext: RouterContext<TrustedRequestMeta | undefined> =
  registry[TRUSTED_META_SYMBOL] ??
  (registry[TRUSTED_META_SYMBOL] = createContext<TrustedRequestMeta | undefined>(undefined));

/** 进程级（或每测试应用实例独立）三维 LRU + Single-Flight 缓存上下文键 */
export const portalCacheContext: RouterContext<PortalThreeDimCache | undefined> =
  registry[PORTAL_CACHE_SYMBOL] ??
  (registry[PORTAL_CACHE_SYMBOL] = createContext<PortalThreeDimCache | undefined>(undefined));
