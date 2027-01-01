# ADR-0002: 零反射 SEO 收敛矩阵、代理直连交互流与新闻/公告双类型路由探测

- **状态**：`Accepted`
- **日期**：`2027-01-01`
- **作者**：`Ateng`

---

## 决策摘要

`ateng-solid-portal-web` 在全量门户业务闭环与真 SEO 阶段确立三项若缺上下文极易被后续贡献者误改为常规习惯的架构决策：① 以权威公网基址（Canonical Public Origin）作为全站绝对 SEO 链接的唯一真源，未绑定主域名或经副域名/兜底路径访问时主动省略 Canonical 并由 `/robots.txt` 默认禁止抓取；② 浏览器交互型写接口与大文件签链（验证码、商务留资、资料下载）经 `Scoped Portal Proxy` 客户端直连且服务端升级为原生流式转发，不经 React Router 路由 `action` 二次中转，验证码按需客户端懒加载；③ 新闻资讯（`NEWS`）与企业公告（`NOTICE`）共享洁净规范路径 `/news/:slug`，详情 `loader` 在草稿预览态收到 `131018` 时显式继续回探 `NOTICE`，防止后台预览公告草稿被误判为 `403`。

---

## 1. 零反射 SEO 收敛矩阵与副域名默认禁止抓取

- **背景与决策**：对外多租户官网严禁反射入站 `Host` 或 `X-Forwarded-Host` 拼装绝对 URL，否则既会引发 Host Header 缓存投毒，又会在多域名绑定或本地开发时向搜索引擎输出回环地址或重复站点权重。权威公网基址唯一按 `https://<bootstrap.primaryDomain>` ➔ `PORTAL_PUBLIC_ORIGIN` 推导：
  - 页面 `<head>`：具备权威公网基址且非 `/s/:siteCode/**`、非 `/search` 时，由 React Router 原生 `meta()` 统一输出 `<link rel="canonical">`、全量可用语种 `<link rel="alternate" hrefLang>` / `x-default` 与原生自动转义 `<` ➔ `\u003c` 的 `script:ld+json`（全仓零 `dangerouslySetInnerHTML`）；无权威基址时省略绝对规范链，绝不编造回环地址；
  - `/sitemap.xml`：具备权威公网基址时输出 7 个静态业务入口（覆盖全量启用语种）与 `/portal/sitemap-data` 全部已发布条目及精确 `availableLocales`；无权威基址时返回空 `<urlset/>` 且强制 `private, no-store`；
  - `/robots.txt`：始终禁止抓取 `/search`、`/s/`、`/portal/`、`/public/`、`/storage/`、`/admin/`、`/app/`；仅当存在权威公网基址且当前访问主机与主域名一致（或单站点模式显式配置 `PORTAL_PUBLIC_ORIGIN`）时开放公开路径并声明 `Sitemap:`，未绑定主域、副域名或兜底路由访问默认返回 `User-agent: *\nDisallow: /`。
- **考虑过的备选方案**：
  - 按入站 `X-Forwarded-Proto` + `X-Forwarded-Host` 动态拼装 Canonical 与 Sitemap：存在多副域名分散权重及反代配置疏漏引发的缓存投毒风险。
  - 在组件 JSX 中手动渲染 `<script type="application/ld+json">`：客户端路由跳转时易残留旧页面 Schema 且增加手工转义与同步成本。
- **后果与约束**：单机演示环境或副域名访问时 `/robots.txt` 返回 `Disallow: /` 属于刻意保护行为而非缺陷；生产正式上线须在管理端为站点指定唯一权威主域名（`primaryDomain`）。

---

## 2. 交互型写/签链接口直走流式 `Scoped Portal Proxy` 与验证码懒加载

- **背景与决策**：商务留资（`POST /portal/leads`）、图形验证码（`GET /portal/captcha`）与资料下载签链（`GET /portal/downloads/:id/url`）由轻量浏览器客户端直接调用同源 `Scoped Portal Proxy`（在 `/s/:siteCode/**` 作用域显式附带 `X-Portal-Site-Code` 延续互斥不变量），不通过 React Router 路由 `action` 二次中转；同时 `server/proxy.ts` 响应转发升级为 Node 原生流式管道（`Readable.fromWeb(upstreamRes.body)` 零缓冲直写 `res`，`/storage/local/download` 放宽流式下载超时至 `60s`）。图形验证码仅在浏览器挂载 `/contact` 后按需拉取，不在 SSR `loader` 预生成。
- **考虑过的备选方案**：
  - 使用 React Router `<Form>` + 服务端 `action()` 转发留资与下载请求：不仅多出一跳服务端序列化开销、触发无意义的页面 `loader` 重验证，而且难以精细控制单表单项的 `131012` 自动刷新验证码与双形态 `429 Retry-After` 限流倒计时（应用层 HTTP `200` + `Result.code=429` 与网关层 HTTP `429` 并存）。
  - 在 `/contact` SSR `loader` 阶段预拉验证码并随 HTML 返回：搜索引擎爬虫与扫描器抓取 `GET /contact` 会高频消耗后端 `30次/60s` 限流与 Redis 验证码键。
  - 在 `server/proxy.ts` 继续用 `arrayBuffer()` 整包缓冲响应：生产容器限制 `NODE_OPTIONS=--max-old-space-size=256`，并发经同源代理下载 `50MB` 本地存储资料会导致进程 OOM。
- **后果与约束**：无 JS 爬虫访问 `/contact` 仍可抓取完整企业直连信息与静态表单语义结构，真实访客交互依赖同源代理与前端 Zod v4 校验闭环。

---

## 3. `/news/:slug` 双类型（`NEWS` + `NOTICE`）路由合并与预览态 `131018` 安全回探

- **背景与决策**：官网新闻资讯（`NEWS`）与企业公告（`NOTICE`）对外统一使用洁净规范路径 `/news/:slug`（不将 `?type=` 纳入 Canonical 或 Sitemap），与管理端 `POST /admin/ext/portal/preview-token` 生成的 `suggestedPath`（`/<locale>/news/<slug>?previewToken=...`）严格一致。`/news/:slug` 详情 `loader` 支持可选 `?type=NOTICE` 探测优先提示，默认先请求 `GET /portal/entries/NEWS/:slug`，当后端返回 `131010`（未找到）或**处于携带 `previewToken` 的预览态且返回 `131018`** 时，自动回探 `GET /portal/entries/NOTICE/:slug`；仅当两次均失败时才按最终错误码抛出站点壳 `404` 或预览失效 `403`。
- **考虑过的备选方案**：
  - 将企业公告拆分为独立根路径 `/notices/:slug`：破坏已签收原型「新闻与公告」统一频道信息架构，且与后端既有 `suggestedPath` 路由映射冲突。
  - 在 `/news/:slug` 收到 `131018` 时直接中断抛出 `403`：后端 `PortalPublicContentService` 在 `NEWS` 表未命中目标记录时为防存在性探测会先以 `-1L` 校验令牌并抛 `131018`，导致管理端预览任何 `NOTICE` 草稿必遇 `403` 假失效。
- **后果与约束**：此处的 `131018` 回探仅限定在 `/news/:slug` 明确携带 `previewToken` 且尚未尝试另一候选类型（`NEWS` / `NOTICE`）的单一分支内，绝不绕过后端真实的令牌租户与目标主键校验（若令牌确实过期、跨租户或归属其他条目，第二次探查仍会返回 `131018` 并正确呈现 `403` 预览失效页）。
