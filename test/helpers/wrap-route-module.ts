import {
  UNSAFE_withComponentProps as withComponentProps,
  UNSAFE_withErrorBoundaryProps as withErrorBoundaryProps,
} from 'react-router';

/**
 * 离线 SSR 测试路由模块包装器：
 * React Router v8 Framework Mode 在 Vite 编译期会自动为路由模块注入 `withComponentProps` /
 * `withErrorBoundaryProps` 包装，使组件可解构 `{ loaderData }` 与 `{ error, loaderData }`；
 * 进程内直接组装 `ServerBuild` 时跳过 Vite 编译插件，因此需通过本工具显式补齐同等包装，
 * 实现零侵入生产代码且 1:1 复刻运行态组件 Props 语义。
 *
 * @author Ateng
 * @since 2027-01-01
 */
export function wrapRouteModule<T extends Record<string, unknown>>(routeModule: T): T {
  const wrapped: Record<string, unknown> = { ...routeModule };
  if (typeof routeModule.default === 'function') {
    wrapped.default = withComponentProps(routeModule.default as never);
  }
  if (typeof routeModule.ErrorBoundary === 'function') {
    wrapped.ErrorBoundary = withErrorBoundaryProps(routeModule.ErrorBoundary as never);
  }
  return wrapped as T;
}
