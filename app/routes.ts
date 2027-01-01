import { index, layout, route, type RouteConfig, type RouteConfigEntry } from '@react-router/dev/routes';

/**
 * 共享 4 态 Route Scope 路由定义：
 * 由同一套业务子路由集合组合生成 `/`、`/:locale/**`、`/s/:siteCode/**`、`/s/:siteCode/:locale/**`，
 * 后续 Spec 14C 新增业务路由仅需在 buildScopedChildRoutes 中登记一次即可自动覆盖全部 4 态。
 *
 * @author Ateng
 * @since 2027-01-01
 */

function buildScopedChildRoutes(scopeId: string): RouteConfigEntry[] {
  return [
    index('routes/home.tsx', { id: `${scopeId}-home` }),
    route('products', 'routes/products.tsx', { id: `${scopeId}-products` }),
    route('products/:slug', 'routes/products-detail.tsx', { id: `${scopeId}-products-detail` }),
    route('cases', 'routes/cases.tsx', { id: `${scopeId}-cases` }),
    route('cases/:slug', 'routes/cases-detail.tsx', { id: `${scopeId}-cases-detail` }),
    route('news', 'routes/news.tsx', { id: `${scopeId}-news` }),
    route('news/:slug', 'routes/news-detail.tsx', { id: `${scopeId}-news-detail` }),
    route('docs', 'routes/docs.tsx', { id: `${scopeId}-docs` }),
    route('docs/:slug', 'routes/docs-detail.tsx', { id: `${scopeId}-docs-detail` }),
    route('downloads', 'routes/downloads.tsx', { id: `${scopeId}-downloads` }),
    route('contact', 'routes/contact.tsx', { id: `${scopeId}-contact` }),
    route('pages/:slug', 'routes/pages-detail.tsx', { id: `${scopeId}-pages-detail` }),
    route('search', 'routes/search.tsx', { id: `${scopeId}-search` }),
    route('*', 'routes/not-found.tsx', { id: `${scopeId}-splat` }),
  ];
}

export default [
  // 0. 顶层 SEO 资源路由（严格置于动态 :locale 之前，避免被误匹配为语种前缀）
  route('sitemap.xml', 'routes/sitemap-xml.ts', { id: 'portal-sitemap-xml' }),
  route('robots.txt', 'routes/robots-txt.ts', { id: 'portal-robots-txt' }),
  // 1. 兜底站点编码 + 次语种作用域（/s/:siteCode/:locale/**）
  route(
    's/:siteCode/:locale',
    'routes/portal-layout.tsx',
    { id: 'scope-site-locale' },
    buildScopedChildRoutes('site-locale'),
  ),
  // 2. 兜底站点编码默认语种作用域（/s/:siteCode/**）
  route(
    's/:siteCode',
    'routes/portal-layout.tsx',
    { id: 'scope-site' },
    buildScopedChildRoutes('site'),
  ),
  // 3. 独立域名次语种作用域（/:locale/**，在 loader 中强校严格 BCP-47 格式）
  route(
    ':locale',
    'routes/portal-layout.tsx',
    { id: 'scope-locale' },
    buildScopedChildRoutes('locale'),
  ),
  // 4. 独立域名默认语种作用域（/**）
  layout('routes/portal-layout.tsx', { id: 'scope-root' }, buildScopedChildRoutes('root')),
] satisfies RouteConfig;
