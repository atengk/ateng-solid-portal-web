import { index, type RouteConfig } from '@react-router/dev/routes';

/**
 * React Router v8 声明式路由入口（最小可运行 SSR 骨架，后续切片扩展为 4 态共享 Route Scope）。
 *
 * @author Ateng
 * @since 2027-01-01
 */
export default [index('routes/home.tsx')] satisfies RouteConfig;
