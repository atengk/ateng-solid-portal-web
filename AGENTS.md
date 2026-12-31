# ateng-solid-portal-web 开发与 AI Agent 协作规范 (AGENTS.md)

本仓库为 **ateng-solid** 全端聚合工作区第 7 独立子仓——面向外部访客与搜索引擎的多租户企业官网与 CMS 内容门户端（React 19 + React Router v8 SSR + Express 5，默认端口 `28004`，容器内端口 `8080`）。

---

## 1. 核心架构红线

1. **生态与无头原语锁定（`ADR-0016`）**：UI 无头原语唯一使用 `@base-ui/react`，显式豁免前端 `yalc` 门禁；禁止引入 `@atengk/*`（Vue `ateng-ui`）或 `radix-ui`/`@radix-ui/*`，并与 `ateng-solid-desktop` 严守跨端零私有前端共享包。
2. **全仓零裸 HTML 注入**：所有 Markdown 正文在服务端经 `app/lib/markdown.server.ts` 编译为 `SafeHastRoot`，客户端经 `<SafeMarkdownView>` 纯 `React.createElement` 二次校验渲染；ESLint 10 与 `.githooks` 全仓零例外拦截 `dangerouslySetInnerHTML` 及客户端导入 `*.server`/`server/**`。
3. **纯公开匿名与防串站边界**：仅消费后端公开 `/portal/**` 与 `/public/ext/i18n/**` 端点，严禁在 SSR 读取访客 `Cookie` 决定首屏 `color-scheme`；`site:<siteCode>` 路径模式刻意省略 `X-Portal-Host` 仅发 `X-Portal-Site-Code`；未知域名（`131001`）与停用租户（`131003`）必须渲染中性静态 `404` 严禁泄漏租户 `0` 品牌。
4. **环境变量隔离与根目录零部署文件**：`API_UPSTREAM`、`PORTAL_TRUST_PROXY` 等服务端配置严禁冠以 `VITE_` 前缀；容器与编排资产收敛于 `deploy/{docker,compose}/`，根目录仅留 `.dockerignore`。
5. **公共规约单源与验证门禁时机**：`docs/agents/*.md` 仅由根仓 `bash scripts/workspace.sh sync-rules` 单向同步，禁止直接编辑子仓副本；遵循 `main`（只读发布）+ `dev`（日常开发）与 Conventional Commits，推送远端前统一执行 `pnpm typecheck && pnpm lint && pnpm test && pnpm build`。

---

## 2. 源码目录分层

- `server/`：统一 Express 5 SSR 入口（`env.ts`、`security.ts`、`host.ts`、`proxy.ts`、`app.ts`、`index.ts`），构建期由 `scripts/build-server.mjs` 预编译为纯 ESM `build/server-entry.mjs`。
- `app/api/`：12 项 `/portal/**` 公开契约声明（`types.ts`）、错码映射（`errors.ts`）与三维缓存客户端（`client.server.ts`）。
- `app/lib/`：请求上下文令牌（`context.server.ts`）、三维双模缓存（`cache.server.ts`）、4 态 `Route Scope`（`route-scope.ts`）、`ext-i18n` 弱联动（`i18n.ts`/`i18n.server.ts`）、安全内容管线（`safe-hast.ts`/`markdown.server.ts`）与三态主题/HSL 动态主色（`theme.ts`）。
- `app/components/`：客户端纯 React 组件（`BrandMark.tsx`、`ThemeSwitcher.tsx`、`PortalShell.tsx`、`PortalErrorPages.tsx`、`SafeMarkdownView.tsx`）。
- `app/routes/` 与 `app/root.tsx`：共享 4 态作用域布局（`portal-layout.tsx`）、底盘联调首页（`home.tsx`）与站点壳缺页兜底（`not-found.tsx`）。
- `deploy/`：单进程非 root（UID `1001`）Node 22 `docker/Dockerfile` 与单应用 `compose/{compose.yaml,.env.example}`。
- `test/`：接缝一（Node 进程内真实 Express/SSR）、接缝二（`happy-dom` 组件交互与 XSS 校验）与接缝三（ESLint 硬禁令自检）。

---

## 3. 按需必读文档（按场景触发）

| 触发场景 | 必读文档 |
| :--- | :--- |
| 讨论领域概念、命名路由/缓存/品牌边界或防反模式词漂移 | [`CONTEXT.md`](./CONTEXT.md) |
| 修改 Express 入口、互斥站点解析、三维缓存或 `SafeHast` 渲染架构 | [`docs/adr/0001-unified-express-ssr-runtime-and-safe-hast-pipeline.md`](./docs/adr/0001-unified-express-ssr-runtime-and-safe-hast-pipeline.md) |
| 调整 `/portal/**` 契约、错误码、多语种或环境变量约定 | [`docs/agents/contracts.md`](./docs/agents/contracts.md) |
| 编写新组件/服务端模块、拆分大文件或补充代码注释 | [`docs/agents/coding-standards.md`](./docs/agents/coding-standards.md) |
| 新特性交付后 1:1 更新 `README.md` / `llms.txt` / 规格文档 | [`docs/agents/documentation-specification.md`](./docs/agents/documentation-specification.md) |
| 查阅全仓库文档导航与容器部署参考 | [`README.md`](./README.md) · [`llms.txt`](./llms.txt) |
