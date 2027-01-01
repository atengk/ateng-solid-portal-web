/**
 * Vitest 离线测试公共前置钩子。
 *
 * @author Ateng
 * @since 2027-01-01
 */
import '@testing-library/jest-dom/vitest';

// happy-dom 的 Response 尚未实现 Fetch 规范的 bytes()，为 @shikijs/engine-oniguruma 内联 WASM 加载补齐最小兼容垫片
if (typeof Response !== 'undefined' && typeof Response.prototype.bytes !== 'function') {
  Object.defineProperty(Response.prototype, 'bytes', {
    configurable: true,
    writable: true,
    value: async function bytes(this: Response): Promise<Uint8Array> {
      return new Uint8Array(await this.arrayBuffer());
    },
  });
}
