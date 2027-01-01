# ateng-solid-portal-web 开发与 AI Agent 协作规范 (AGENTS.md)

本仓库为 **ateng-solid** 全端聚合工作区第 7 独立子仓——面向外部访客与搜索引擎的多租户企业官网与 CMS 内容门户端（React 19 + React Router v8 SSR + Express 5，默认端口 `28004`，容器内端口 `8080`）。

---

## 1. 核心架构红线

1. **生态、无头原语与克制动效锁定（`ADR-0016`）**：UI 无头原语唯一使用 `@base-ui/react`，显式豁免前端 `yalc` 门禁；ESLint 10 与 `.githooks` 五条硬禁令拦截 `@atengk/*`（Vue `ateng-ui`）、`radix-ui`/`@radix-ui/*`、`dangerouslySetInnerHTML`、客户端导入 `*.server`/`server/**`，以及从 `motion/react` 导入全量 `motion.*` 或导入 `framer-motion`；全站动效必须经 `app/root.tsx` 的 `<MotionConfig reducedMotion="user">` + `<LazyMotion features={domAnimation} strict>` 按需使用 `m.*`，首屏 Hero 严禁 `initial={{ opacity: 0 }}`，且与 `ateng-solid-desktop` 严守跨端零私有前端共享包。
2. **全仓零裸 HTML 注入**：所有 Markdown 正文在服务端经 `app/lib/markdown.server.ts` 编译为 `SafeHastRoot`，客户端经 `<SafeMarkdownView>` 纯 `React.createElement` 二次校验渲染；站内搜索摘录高亮经 `HighlightedSnippet` 纯 React 切片呈现；全站 JSON-LD 经 `schema-dts` + React Router 原生 `script:ld+json` 自动转义，全仓零例外禁绝 `dangerouslySetInnerHTML`。
3. **纯公开匿名、零反射真 SEO 与防串站边界**：仅消费后端公开 `/portal/**` 与 `/public/ext/i18n/**` 端点，严禁在 SSR 读取访客 `Cookie` 决定首屏 `color-scheme`；`site:<siteCode>` 路径模式刻意省略 `X-Portal-Host` 仅发 `X-Portal-Site-Code`；未知域名（`131001`）与停用租户（`131003`）必须渲染中性静态 `404` 严禁泄漏租户 `0` 品牌；规范链接、多语种 `hreflang`、`/sitemap.xml` 与 `/robots.txt` 严格基于 `Canonical Public Origin`（`primaryDomain` ➔ `PORTAL_PUBLIC_ORIGIN`），严禁反射入站 `Host` / `X-Forwarded-Host`；`/search`、`/contact` 与 `?previewToken` 响应强制 `Cache-Control: private, no-store`。
4. **环境变量隔离与根目录零部署文件**：`API_UPSTREAM`、`PORTAL_TRUST_PROXY`、`PORTAL_PUBLIC_ORIGIN` 等服务端配置严禁冠以 `VITE_` 前缀；容器与编排资产收敛于 `deploy/{docker,compose}/`，根目录仅留 `.dockerignore`。
5. **公共规约与单仓脱壳工具单源同步**：`docs/agents/*.md` 仅由根仓 `bash scripts/workspace.sh sync-rules` 单向同步，`scripts/customize.sh` 与 `scripts/customize/` 仅由根仓 `bash scripts/workspace.sh sync-tools` 单向分发，均禁止直接编辑子仓副本；遵循 `main`（只读发布）+ `dev`（日常开发）与 Conventional Commits，推送远端前统一执行 `pnpm typecheck && pnpm lint && pnpm test && pnpm build`。

---

## 2. 源码目录分层

- `server/`：统一 Express 5 SSR 入口（`env.ts`、`security.ts`、`host.ts`、流式管道 `proxy.ts`、`app.ts`、`index.ts`），构建期由 `scripts/build-server.mjs` 预编译为纯 ESM `build/server-entry.mjs`。
- `app/api/`：12 项 `/portal/**` 公开契约声明（`types.ts`）、错码映射 `131001~131024`/`40003`（`errors.ts`）、三维缓存服务端客户端（`client.server.ts`）与浏览器同源代理交互客户端（`proxy-client.ts`）。
- `app/lib/`：请求上下文令牌（`context.server.ts`）、三维双模缓存（`cache.server.ts`）、4 态 `Route Scope`（`route-scope.ts`）、`ext-i18n` 弱联动（`i18n.ts`/`i18n.server.ts`）、安全内容管线（`safe-hast.ts`/`markdown.server.ts`）、三态主题与 HSL 动态主色（`theme.ts`）、权威公网基址零反射 SEO 与 JSON-LD（`seo.ts`）、静态线性图标白名单（`icons.ts`）、内容提取与安全高亮切片工具（`portal-content.ts`）及通用路由服务端加载器辅助（`portal-route.server.ts`）。
- `app/components/`：客户端纯 React 组件（`BrandMark.tsx`、`ThemeSwitcher.tsx`、`PortalShell.tsx`、`PortalErrorPages.tsx`、`SafeMarkdownView.tsx`、`PortalEntryCards.tsx`、`PortalHomeBlocks.tsx`、`PortalChannelPrimitives.tsx`）。
- `app/routes/` 与 `app/root.tsx`：顶层 SEO 资源路由（`sitemap-xml.ts`、`/sitemap.xml`；`robots-txt.ts`、`/robots.txt`）、共享 4 态作用域布局（`portal-layout.tsx`）以及全量 14 个业务与兜底子路由（`home.tsx`、`products.tsx`、`products-detail.tsx`、`cases.tsx`、`cases-detail.tsx`、`news.tsx`、`news-detail.tsx`、`docs.tsx`、`docs-detail.tsx`、`downloads.tsx`、`contact.tsx`、`pages-detail.tsx`、`search.tsx`、`not-found.tsx`）。
- `public/`：静态兜底品牌图标槽位（默认 `favicon.svg` 及脱壳自定义的 `brand-logo.<ext>` / `favicon.<ext>`，构建期直拷 `build/client/`）。
- `deploy/`：单进程非 root（UID `1001`）Node 22 `docker/Dockerfile` 与单应用 `compose/{compose.yaml,.env.example}`。
- `scripts/`：纯 ESM 服务端入口预编译脚本（`build-server.mjs`）、发版与提交脚本，以及由根仓单向分发的单仓白标脱壳工具（`customize.sh` 与 `customize/`）。
- `test/`：接缝一（`test/server/` 9 套 Node 进程内真实 Express/SSR/SEO 闭环测试）、接缝二（`test/components/` 6 套 `happy-dom` 组件交互、留资防刷、跨频道闭环与 XSS 校验测试）与接缝三（`test/guards/eslint-bans.test.ts` 五条硬禁令与全仓源码静态扫描守卫）。

---

## 3. 按需必读文档（按场景触发）

| 触发场景 | 必读文档 |
| :--- | :--- |
| 讨论领域概念、命名路由/缓存/品牌/权威公网基址边界或防反模式词漂移 | [`CONTEXT.md`](./CONTEXT.md) |
| 修改 Express 入口、互斥站点解析、三维缓存或 `SafeHast` 渲染架构 | [`docs/adr/0001-unified-express-ssr-runtime-and-safe-hast-pipeline.md`](./docs/adr/0001-unified-express-ssr-runtime-and-safe-hast-pipeline.md) |
| 修改零反射 SEO、`sitemap.xml`/`robots.txt`、浏览器代理直连或 `/news/:slug` 双类型回探 | [`docs/adr/0002-seo-zero-reflection-proxy-interactions-and-dual-news-routing.md`](./docs/adr/0002-seo-zero-reflection-proxy-interactions-and-dual-news-routing.md) |
| 调整 `/portal/**` 契约、错误码、多语种或环境变量约定 | [`docs/agents/contracts.md`](./docs/agents/contracts.md) |
| 编写新组件/服务端模块、拆分大文件或补充代码注释 | [`docs/agents/coding-standards.md`](./docs/agents/coding-standards.md) |
| 新特性交付后 1:1 更新 `README.md` / `llms.txt` / 规格文档 | [`docs/agents/documentation-specification.md`](./docs/agents/documentation-specification.md) |
| 生产容器部署、Compose `profiles: ["portal"]`、双跳反代限流或多租户域名签收 | [`docs/deployment.md`](./docs/deployment.md) |
| 查阅全仓库文档导航与容器部署参考 | [`README.md`](./README.md) · [`llms.txt`](./llms.txt) |
