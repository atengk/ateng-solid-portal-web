# ADR-0001: 统一 Express 5 SSR 入口、互斥站点缓存与 SafeHast 安全渲染管线

- **状态**：`Accepted`
- **日期**：`2027-01-01`
- **作者**：`Ateng`

---

## 决策摘要

`ateng-solid-portal-web` 在建仓底盘阶段确立三项高反转成本、若无上下文极易被后续贡献者误改的架构决定：① 以单一 Express 5 工厂同时承载开发态、本地预览与容器生产态，并在构建期预编译独立纯 ESM 入口；② 强制 `Site Host Key` 在 `host:` 与 `site:` 双态间互斥传头，配合 `(siteHostKey, locale, cacheKey)` 三维双模 `ETag`/`304` 缓存；③ 在服务端将不受信任 Markdown 预编译为精简可序列化 `SafeHastRoot`，客户端以纯 `React.createElement` 递归二次校验渲染，全仓零例外封禁 `dangerouslySetInnerHTML`。

---

## 1. 单一 Express 5 入口三态同源 + 预编译纯 ESM 入口

- **背景与决策**：放弃「开发态用框架内置 dev server、生产态另起独立 Express Server」的双轨做法，由 `server/app.ts` + `server/index.ts` 通过 `createPortalApp()` 统一承接开发态（Vite `middlewareMode`）、生产态与进程内测试，并在 `pnpm run build` 时经 `scripts/build-server.mjs` 将服务端入口预编译为 `build/server-entry.mjs`。
- **考虑过的备选方案**：
  - 使用 `@react-router/serve` 托管生产包、在 Vite `server.proxy` 另写一套开发代理：会导致 `/healthz`、每请求 `cspNonce` 安全响应头、入站伪造头剥离与 `64KB` 留资限额在开发与生产间漂移，且无法在生产容器内关闭多余透传路径。
  - 在生产镜像内保留 `tsx` 与 `typescript` 直接运行 `server/index.ts`：会把数百 MB 开发依赖打入运行镜像，违背 `ADR-0012` 轻量非 root 交付原则。
- **后果与约束**：`build/server-entry.mjs` 与 `build/server/index.js` 分属两份构建产物，所有跨边界 React Router `createContext` 令牌（`app/lib/context.server.ts`）必须经 `Symbol.for(...)` 锚定在 `globalThis`，否则运行期会出现上下文键身份分裂。

---

## 2. `Site Host Key` 互斥双态 + 三维 `ETag`/`304` 双模缓存

- **背景与决策**：后端 `PortalSiteResolver` 在多租户模式下按「先归一化域名、后站点编码」序解析站点，且 Node 原生 `fetch()` 会按 Fetch 规范静默丢弃自定义 `Host` 头。因此门户在域名态（`host:<normalizedHost>`）仅发 `X-Portal-Host`，在兜底编码态（`site:<siteCode>`）**刻意省略 `X-Portal-Host`**、仅发 `X-Portal-Site-Code`；同时在 SSR 进程内维护 `(siteHostKey, locale, cacheKey)` 有上限 LRU + Promise Single-Flight 缓存，以 `PORTAL_CACHE_TTL_MS` 统一生产 `30s` 抗突发（过期携 `If-None-Match` 复用后端 `304`）与开发/验收 `0ms` 条件回源零脏读两种模式。
- **考虑过的备选方案**：
  - 在 `/s/:siteCode` 路由同时透传 `X-Portal-Host` 与 `X-Portal-Site-Code`：当访客通过已绑定的租户 A 域名访问 `/s/tenant-b` 时，后端会优先命中租户 A 域名，造成跨租户内容与缓存键错位。
  - 放弃进程内合并缓存，所有 SSR 读请求直接裸透传后端：单容器内网 IP 会瞬间触发后端公开接口按 IP 限流导致雪崩。
  - 引入前端直连共享 Redis 缓存：增加强状态中间件耦合，违背单应用无状态交付边界。
- **后果与约束**：写请求、携带 `?previewToken` 的请求、`/search` 检索端点与任何错误响应永不写入缓存；遇到租户停用或站点下线错误时主动驱逐同键旧条目。

---

## 3. `SafeHastRoot` 可序列化安全 AST 替代 `dangerouslySetInnerHTML`

- **背景与决策**：React Router v8 属于非 RSC 模型，`loader` 产出必须跨 SSR/水合边界 JSON 序列化。服务端独占执行 `512KB` 字节护栏 ➔ `remark-parse`/`remark-gfm`/`remark-rehype({ allowDangerousHtml: false })` ➔ `rehype-slug`/`rehype-autolink-headings` ➔ 收紧版 `rehype-sanitize` ➔ 进程单例 CSS Variables 双主题 Shiki（20 门白名单语言，未知静默降级 `plaintext`）➔ `SHA-256` 256 篇 LRU 缓存，输出剥离 `position` 与注释的精简 `SafeHastRoot`；客户端 `<SafeMarkdownView>` 仅以纯 `React.createElement` 递归渲染并做二次标签/URL 协议/`--shiki-*` 样式白名单校验。
- **考虑过的备选方案**：
  - 服务端输出清洗后的 HTML 字符串并在客户端用 `dangerouslySetInnerHTML` 注入：难以阻断后续演进误引入裸 HTML 注入点，且无法在 React 组件层拦截外链安全属性、图片懒加载与代码块交互按钮。
  - 在浏览器端加载 `react-markdown` + `shiki` WASM 实时解析：显著增大首屏 JS/WASM 下载体积，拖累公网官网 LCP 与移动端体验。
- **后果与约束**：ESLint 10 与 `.githooks` 全仓零例外拦截 `dangerouslySetInnerHTML` 及客户端导入 `*.server`/`server/**`；Shiki 颜色通过 CSS Variables 映射到 `--solid-portal-code-*` 浅深双态令牌，实现零水合闪烁。
