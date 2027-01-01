# ateng-solid-portal-web 企业对外官网与多租户 CMS 门户端

> **一句话定位**：**ateng-solid** 全端聚合工作区第 7 独立子仓——基于 React 19 + React Router v8 Framework Mode 真 SSR + Express 5 薄生产 Server 的企业对外官网与多租户 CMS 内容门户端（宿主机默认端口 **`28004`**，容器内端口 **`8080`**），100% 消费后端纯公开匿名 `/portal/**` 契约，覆盖 10 类受控首页区块、8 大业务频道、流式受控同源代理与零反射真 SEO，依据 [`ADR-0016`](https://github.com/atengk/ateng-solid/blob/dev/docs/adr/0016-enterprise-portal-react-ssr-and-cms-architecture.md) 永久豁免 `ateng-ui`（`@atengk/*`）与前端 `yalc` 门禁。

---

## 界面预览

> 基于 `1440×900` 桌面视口、生产预览模式与默认站点 `/s/000000` 实拍（全部演示数据均为虚构示例信息），支持浅色 / 暗黑双态主题与中英双语切换。

| 首页首屏（浅色 · Hero 公告胶囊与指标带） | 首页首屏（暗黑模式） |
| :---: | :---: |
| ![首页首屏（浅色）](./docs/assets/screenshots/home-light.webp) | ![首页首屏（暗黑模式）](./docs/assets/screenshots/home-dark.webp) |

<details>
<summary>展开查看首页 10 类区块长图、英文版与全部业务频道截图（10 张）</summary>

| 首页完整 10 类受控区块（浅色长图） | 英文多语种切换（`/en-US`） |
| :---: | :---: |
| ![首页完整 10 类受控区块](./docs/assets/screenshots/home-full-light.webp) | ![英文多语种切换](./docs/assets/screenshots/home-en.webp) |
| **产品与解决方案列表（分类胶囊与置顶精选）** | **产品详情（规格参数、关联案例与资料下载）** |
| ![产品与解决方案列表](./docs/assets/screenshots/products-list.webp) | ![产品详情](./docs/assets/screenshots/product-detail.webp) |
| **客户案例（行业筛选与量化成效指标）** | **新闻与公告（类型切换、标签与阅读数）** |
| ![客户案例](./docs/assets/screenshots/cases-list.webp) | ![新闻与公告](./docs/assets/screenshots/news-list.webp) |
| **三栏帮助文档（多级目录、表格代码块与粘性目录）** | **公开资料下载中心（版本、规格与下载计数）** |
| ![三栏帮助文档](./docs/assets/screenshots/docs-detail.webp) | ![公开资料下载中心](./docs/assets/screenshots/downloads.webp) |
| **商务咨询与预约演示（图形验证码与加密留资）** | **站内全文检索（跨频道聚合与安全高亮）** |
| ![商务咨询与预约演示](./docs/assets/screenshots/contact.webp) | ![站内全文检索](./docs/assets/screenshots/search.webp) |

</details>

---

## 0. 对外契约与全量能力全景速查矩阵

| 能力域 | 核心模块 / 组件 / 端点 | 路由路径 / 协议边界 | 关键配置项 / 令牌 | 边界防御与错误语义 | 锚定离线测试 (`test/**/*.test.{ts,tsx}`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **薄 Server 与安全头** | `server/{index,app,env,security}.ts` | `GET /healthz` · `/assets/*` · `/{*splat}` | `PORT` · `HOST` · `API_UPSTREAM` · `PORTAL_TRUST_PROXY` | 每请求 16B CSPRNG `cspNonce`、`Cache-Control: no-store` 探活、`/assets/*` 1 年不可变缓存 | `test/server/chassis.test.ts` |
| **流式受控同源代理** | `server/{host,proxy}.ts` | 白名单 `GET/HEAD` `/portal/**`、`/public/ext/i18n/**`、`/storage/local/download`；`POST /portal/leads` | `PORTAL_TRUST_PROXY`（默认 `loopback`） | Web Stream ➔ Node Readable 零堆缓冲流式转发（`/storage/local/download` `60s` 超时）、`64KB` 请求体硬限（`413`）、拦截 `/admin/**`/`/app/**`/`/open/**`（`404`）、剥离伪造头与 `Cookie`/`Set-Cookie`、`host:`/`site:` 互斥 | `test/server/proxy-and-routing.test.ts` |
| **共享 4 态路由作用域** | `app/routes.ts` · `app/lib/route-scope.ts` · `app/routes/portal-layout.tsx` | `/` · `/:locale/**` · `/s/:siteCode/**` · `/s/:siteCode/:locale/**` | `portalHref()` · 严格 BCP-47 校验 | 命中动态 `defaultLocale` 返 `301` 归一（携带 `previewToken` 时改返 `302` + `private, no-store` 防令牌进公共缓存）；`/s/:siteCode/**` 与预览加 `noindex, nofollow` | `test/server/proxy-and-routing.test.ts` · `test/server/cache-and-api.test.ts` |
| **三维双模缓存与 12 项契约** | `app/lib/cache.server.ts` · `app/api/{types,errors,client.server}.ts` · `app/lib/portal-route.server.ts` | 全部 12 项 `/portal/**` 公开接口 | `PORTAL_CACHE_TTL_MS`（`30000` / `0`）· `PORTAL_CACHE_MAX_ENTRIES`（`1000`） | `(siteHostKey, locale, cacheKey)` LRU + Single-Flight + `ETag`/`304`；写/预览/`/search`/错误零缓存；业务错码 `131001~131024` 与 `40003` 精确归一化 | `test/server/cache-and-api.test.ts` |
| **浏览器同源代理客户端** | `app/api/proxy-client.ts` | `GET /portal/captcha` · `POST /portal/leads` · `GET /portal/downloads/:id/url` | `X-Portal-Site-Code`（仅 `/s/:siteCode/**`） | 仅走同源代理不经路由 `action` 中转、不伪造 `X-Portal-Host`、校验 Data URI 前缀与下载链接协议、识别应用层与网关双形态 `429 Retry-After` | `test/components/docs-downloads-contact.test.tsx` · `test/components/cross-channel-journeys.test.tsx` |
| **`ext-i18n` 弱联动** | `app/lib/{i18n,i18n.server}.ts` | `GET /public/ext/i18n/bundle?lang=<locale>` | `PORTAL_I18N_TIMEOUT_MS`（`1500`） | `1.5s` 硬超时 + `60s` 负缓存静默回落内置 `zh-CN`/`en-US` 词典；仅合并 `portal.*` 键 | `test/server/cache-and-api.test.ts` |
| **安全内容管线** | `app/lib/{safe-hast,markdown.server}.ts` · `app/components/SafeMarkdownView.tsx` | SSR `SafeHastRoot` + `toc[]` ➔ 客户端纯 `React.createElement` | `--solid-portal-code-*` · `--shiki-*` | `512KB` 容量护栏、收紧 `rehype-sanitize`、DOM Clobbering 守卫、20 语言单例 Shiki、`SHA-256` 256 篇 LRU、全仓零 `dangerouslySetInnerHTML` | `test/server/markdown-pipeline.test.ts` · `test/components/safe-markdown-view.test.tsx` |
| **防闪烁主题、动效根壳与页壳** | `app/lib/theme.ts` · `app/root.tsx` · `app/components/{BrandMark,ThemeSwitcher,PortalShell,PortalErrorPages}.tsx` · `public/favicon.svg` | `<meta name="color-scheme">` + `<script nonce>` + `<html style>` + 响应页壳与降级页 | `--solid-portal-primary-*` · `solid-portal:color-mode` · `BRAND_CONFIG`（含 `faviconSrc` 与 503 自定义 Logo 槽位） | 零 SSR Cookie 防 CDN 串缓存；HSL 派生 8 令牌且暗底对比度 `>= 4.5:1`；`MotionConfig(reducedMotion="user")` + `LazyMotion(domAnimation, strict)` + `sonner`；空导航回退标准 6 项业务入口、搜索图标与受 `leadEnabled` 门控的联系按钮；全错码防跨租户泄漏 | `test/server/error-matrix-and-theme.test.ts` · `test/components/portal-shell-and-errors.test.tsx` |
| **10 类受控首页区块** | `app/routes/home.tsx` · `app/components/{PortalHomeBlocks,PortalEntryCards}.tsx` · `app/lib/{icons,portal-content}.ts` | `/`（4 态共享）· `GET /portal/home` | 10 类白名单 `blockType` · 静态线性图标白名单 | 首屏 Hero 零 `opacity: 0`、无配图零硬编码框架图、未知 `blockType` 静默忽略、`<details>` 原生 FAQ 双向展开收起、`HOME` 草稿预览与 `Organization`+`WebSite`+`FAQPage` JSON-LD | `test/server/home-blocks-ssr.test.ts` · `test/components/home-blocks.test.tsx` |
| **5 大内容频道与搜索** | `app/routes/{products,products-detail,cases,cases-detail,news,news-detail,pages-detail,search}.tsx` · `app/components/PortalChannelPrimitives.tsx` | `/products{,/:slug}` · `/cases{,/:slug}` · `/news{,/:slug}` · `/pages/:slug` · `/search` | `extraI18n.{specs,metrics}` · `?type=NOTICE` | 并行 `size=50` 缓存聚合稳定分类胶囊；`/news/:slug` 承接 `NEWS`/`NOTICE`（含预览态 `131018` 安全回探 `NOTICE`）；`/search` 纯 React 安全高亮 + `private, no-store` + `noindex` | `test/server/channels-and-search-ssr.test.ts` · `test/components/channels-and-search.test.tsx` |
| **帮助文档、资料下载与商务留资** | `app/routes/{docs,docs-detail,downloads,contact}.tsx` | `/docs` · `/docs/:slug` · `/downloads` · `/contact` | `?product=` · `?type=` · `utm_*` · `websiteTrap` | `/docs` `302` 跳转首篇（空树呈空态）、`/docs/:slug` 三栏阅读与预览左树降级；`/downloads` 签链直下与即时刷新下载数；`/contact` `private, no-store`、Zod v4 手机/邮箱至少一项 + 国际 E.164、验证码客户端懒拉、`131012`/`131013`/`131014`/`131015`/双形态 `429`/`40003`/`413` 与雪花回执 | `test/server/docs-downloads-contact-ssr.test.ts` · `test/components/docs-downloads-contact.test.tsx` · `test/components/cross-channel-journeys.test.tsx` |
| **零反射真 SEO 与站点地图** | `app/lib/seo.ts` · `app/routes/{sitemap-xml,robots-txt}.ts` | `GET /sitemap.xml` · `GET /robots.txt` · 全路由 `meta()` | `Canonical Public Origin`（`primaryDomain` ➔ `PORTAL_PUBLIC_ORIGIN`） | 绝不反射入站 `Host`/`X-Forwarded-Host`；`schema-dts` + React Router 原生 `script:ld+json` 自动转义 `<`；未绑主域或副域名 `/robots.txt` 默认 `Disallow: /` 护主域权重 | `test/server/seo-and-resources.test.ts` |
| **容器与治理守卫** | `deploy/docker/Dockerfile` · `deploy/compose/` · `.github/workflows/{ci,release}.yml` · `eslint.config.mjs` · `.githooks/` | `8080 -> 28004` · GHCR + ACR 双架构 | `BASE_IMAGE_REGISTRY` · `APP_PORT` · `NODE_OPTIONS` | 非 root UID `1001`、`pnpm deploy --prod` 零 devDep、Node 原生 `fetch` `/healthz`、ESLint 五条硬禁令（含禁全量 `motion.*`）与全仓源码静态扫描守卫 | `test/guards/eslint-bans.test.ts` |

> **当前交付状态说明**：本仓库已完成第六阶段 `Spec 14B`（独立建仓与 SSR 安全底盘）、`Spec 14C`（10 类受控首页区块、8 大业务频道、流式代理、零反射真 SEO 与 `/sitemap.xml` + `/robots.txt` 全量业务闭环）及 `Spec 14D`（工作区 `solid.sh` 托管、根仓 Compose `profiles: ["portal"]`、32 档黑盒 E2E、脚手架脱壳 `SCHEMA_VERSION = '1.6'` 单仓分发与生产反代部署手册）全量工程与 1:1 文档闭环。

---

## 1. 模块定位、依赖边界与快速启动

- **引擎与依赖真源**：详见 [`package.json`](./package.json)（Node.js `>=22.22.0`，pnpm `>=11.0.0`）。
- **依赖边界**：
  - 唯一无头 UI 原语锁定 `@base-ui/react`，严禁引入 `@atengk/*` 与 `radix-ui` / `@radix-ui/*`；
  - 动效依赖 `motion/react` 严禁导入全量 `motion.*`（或 `framer-motion`），强制经根壳 `<MotionConfig reducedMotion="user">` + `<LazyMotion features={domAnimation} strict>` 按需使用 `m.*`，且首屏 Hero 严禁 `initial={{ opacity: 0 }}`；
  - 与 `ateng-solid-desktop` 保持跨端零私有前端共享源码包；
  - 业务层零直连数据库或共享 Redis，全部数据经 `API_UPSTREAM` 调用后端 `ateng-solid-ext-portal` 公开匿名端点。

```bash
# 安装依赖
pnpm install

# 启动本地开发服务（Express 5 + Vite middlewareMode，默认 http://127.0.0.1:28004）
pnpm dev

# 四合一质量门禁（推送远端前统一执行）
pnpm typecheck && pnpm lint && pnpm test && pnpm build

# 校验预编译纯 ESM 生产入口语法并启动生产模式（支持 --port 覆盖）
node --check build/server-entry.mjs
pnpm start -- --port 28004
```

---

## 2. 核心架构与请求流转

```mermaid
flowchart LR
    V["外部访客 / 爬虫"] --> E["Express 5 薄 Server<br/>(/healthz · CSP nonce · 流式 Scoped Proxy)"]
    E -->|"GET/HEAD 白名单(60s 流式下载) / POST leads(≤64KB)<br/>剥离 Cookie 与伪造头"| B["后端 API_UPSTREAM<br/>(/portal/** · /public/ext/i18n/**)"]
    E -->|"SSR 业务路由 & /sitemap.xml & /robots.txt"| R["React Router v8 SSR<br/>(4 态 Route Scope + 三维双模缓存)"]
    R -->|"互斥 X-Portal-Host / X-Portal-Site-Code"| B
    R -->|"Markdown 原文 (≤512KB)"| M["Safe Content Pipeline<br/>(rehype-sanitize + 单例 Shiki -> SafeHastRoot)"]
    M -->|"纯 React.createElement + 原生 script:ld+json<br/>零 dangerouslySetInnerHTML"| H["流式 SSR HTML<br/>(零 Cookie color-scheme + HSL 动态主色 + 零反射 SEO)"]
```

---

## 3. 多租户安全接入、缓存与路由底盘

### 3.1 `PORTAL_TRUST_PROXY`、流式受控同源代理与互斥站点解析

- **专属配置**（服务端运行期变量，严禁添加 `VITE_` 前缀）：
  ```env
  API_UPSTREAM=http://127.0.0.1:28100
  PORTAL_TRUST_PROXY=loopback
  ```
- **核心契约与边界防御**：
  - 仅在来源连接命中 `PORTAL_TRUST_PROXY`（默认 `loopback`）时采信 `X-Forwarded-Host` / `X-Forwarded-Proto` / `X-Forwarded-For`，公网直连伪造头直接忽略；
  - `Scoped Portal Proxy` 仅放行 `GET`/`HEAD` 访问 `/portal/**`、`/public/ext/i18n/**`、`/storage/local/download` 与 `POST /portal/leads`（请求体硬上限 `64KB`，超限返 `413`），`/admin/**`、`/app/**`、`/open/**`、`/actuator/**` 直接返 `404`；
  - 响应转发采用 Web Stream ➔ Node `Readable.fromWeb` + `pipeline` 零堆缓冲流式管道透传（妥善响应客户端断开中止上游），并对 `/storage/local/download` 单独放宽至 `60s` 超时，确保 `256MB` 堆上限容器平稳并发转发 `50MB` 本地存储公开资料；
  - 转发前强剥离 `X-Portal-Host`、`satoken-admin`、`satoken-app`、`X-Tenant-Id`、`Authorization`、`Cookie` 与上游 `Set-Cookie`；
  - 域名模式（`host:<normalizedHost>`）仅发 `X-Portal-Host`；路径兜底模式（`site:<siteCode>`）**刻意不发 `X-Portal-Host`**、仅发 `X-Portal-Site-Code`，杜绝已绑域名叠加 `/s/:siteCode` 串站。

### 3.2 三维双模缓存、4 态 `Route Scope` 与 `ext-i18n` 弱联动

- **专属配置**：
  ```env
  PORTAL_CACHE_TTL_MS=30000
  PORTAL_CACHE_MAX_ENTRIES=1000
  PORTAL_UPSTREAM_TIMEOUT_MS=5000
  PORTAL_I18N_TIMEOUT_MS=1500
  ```
- **核心契约与边界防御**：
  - 缓存键固定为 `(siteHostKey, locale, cacheKey)`，具备 LRU 上限淘汰与 Promise Single-Flight 合并；生产态默认 `30s` 免回源、过期携 `If-None-Match` 复用后端 `304`，开发/验收态 `0ms` 每次条件回源零脏读；写请求、`?previewToken`、`/search` 与一切错误响应永不缓存并主动驱逐旧条目；
  - `app/routes.ts` 顶层优先注册 `/sitemap.xml` 与 `/robots.txt` 资源路由（严格位于 `:locale` 之前），其下单源共享 14 个业务/兜底子路由并自动映射到 4 态作用域，所有站内链接经 `portalHref()` 统一拼装；
  - 显式携带等于站点动态 `defaultLocale` 的语种前缀时：普通请求服务端返回 `301` + `Vary: Host` 永久归一重定向至无前缀规范路径（保留查询串）；若携带 `?previewToken` 则改返 `302` + `Cache-Control: private, no-store`，防止预览令牌进入公共缓存；
  - `ext-i18n` 失败或超过 `1500ms` 自动写入 `60s` 负缓存并静默回落仓内 `zh-CN`/`en-US` 静态词典，覆写仅接受 `portal.*` 前缀键。

---

## 4. `Safe Content Pipeline`、防闪烁动态主题与站点页壳

### 4.1 服务端安全编译与 `<SafeMarkdownView>`

- **编译调用示例**（仅限 `*.server.ts` 或路由 `loader` 调用）：
  ```ts
  import { compileMarkdownToSafeHast } from '~/lib/markdown.server';

  export async function loader() {
    const compiled = await compileMarkdownToSafeHast(markdownSource);
    return { ast: compiled.ast, toc: compiled.toc };
  }
  ```
- **纵深防御边界**：
  - 入口强制实施 `512KB` 字节上限，超限输出 `role="status"` 安全纯文本降级节点且不进入 AST/Shiki；
  - 严格按序执行 `remark-parse` ➔ `remark-gfm` ➔ `remark-rehype({ allowDangerousHtml: false })` ➔ `rehype-slug` ➔ `rehype-autolink-headings` ➔ 收紧版 `rehype-sanitize` ➔ DOM Clobbering 守卫与 TOC 提取 ➔ 进程单例 CSS Variables 双主题 Shiki（20 门语言白名单，未知语言静默降级 `plaintext`）➔ `SHA-256` 256 篇 LRU 缓存；
  - 客户端 `<SafeMarkdownView>` 以纯 `React.createElement` 递归渲染并执行二次标签、URL 协议（拦截 `javascript:`/`data:`/`vbscript:`/`//`/`/\`）与 Shiki 5 项受控样式校验，外链自动附加 `target="_blank" rel="noopener noreferrer"`，图片自动注入 `loading="lazy" decoding="async"`，代码块提供一键复制按钮。

### 4.2 零 SSR Cookie 防闪烁三态主题、克制动效根壳与开箱页壳

- **核心机制与边界**：
  - 服务端 `<meta name="color-scheme">` 与 `<html data-theme>` 仅读取站点 `defaultColorMode`，绝不读访客 `Cookie` 污染 CDN `Vary: Host` 公共缓存；
  - 紧跟 `<meta name="color-scheme">` 输出携带每请求 `cspNonce` 的静态首绘前脚本同步访客 `localStorage`（`solid-portal:color-mode`）偏好，消除闪烁；
  - `buildRuntimeBrandStyle(themePrimaryColor)` 对合法 `#RRGGBB` 主色派生浅/深 8 项 `--solid-portal-primary-*` 自定义属性注入 `<html style>`，深色主色自动提亮并校验暗底对比度 `>= 4.5:1`，空值或非法值平滑回落 Precision Slate & Cobalt 默认色板；
  - `app/root.tsx` 统一挂载 `<MotionConfig reducedMotion="user">`、`<LazyMotion features={domAnimation} strict>` 与 `sonner` `<Toaster />`；
  - `PortalShell` 桌面顶栏与移动抽屉内置站内搜索图标与受 `leadEnabled` 门控的联系咨询按钮；当站点未配置页头/页脚导航时自动回退至精简内置标准 6 项业务导航（页脚仅含确定存在的业务根路径，绝不硬链未创建 `/pages/*` 防死链），一旦后台配置任意导航项即 100% 切换为后台树。

---

## 5. 全量业务闭环、同源交互流与零反射真 SEO

### 5.1 10 类受控首页区块与 8 大业务频道

- **首页 10 类受控结构化区块（`PortalHomeBlocks.tsx`）**：按 `sort` 依次渲染 `hero`、`stats`、`features`、`products_showcase`、`cases_showcase`、`news_showcase`、`logo_wall`、`testimonials`、`faq` 与 `cta_banner`，未知 `blockType` 静默忽略；`hero` 首屏零 `opacity: 0` 且无图模式零硬编码框架示意图，`features` 仅映射静态线性图标白名单保 Tree-shaking，`faq` 基于原生 `<details>/<summary>` 实现并与「全部展开 / 全部收起」双向同步。
- **8 大业务频道（统一挂接 4 态 `Route Scope`）**：
  - **产品与方案（`/products`、`/products/:slug`）**：并行复用三维缓存拉取无筛选快照构建稳定分类胶囊；详情页呈现本地化规格参数表（`extraI18n.specs`）、安全正文、关联案例、关联资料即时下载与携带 `?product=:slug&type=DEMO` 跳转 `/contact` 的转化按钮；
  - **客户案例（`/cases`、`/cases/:slug`）**：分类/行业筛选与量化成果卡片、详情顶部量化成效大卡（`extraI18n.metrics`）与关联采用产品回链；
  - **新闻与公告（`/news`、`/news/:slug`）**：全部 / 新闻资讯 / 企业公告切换与置顶徽章；详情统一走 `/news/:slug`（详见 [`ADR-0002`](./docs/adr/0002-seo-zero-reflection-proxy-interactions-and-dual-news-routing.md)），优先按 `?type=NOTICE` 提示，默认先查 `NEWS`，遇 `131010` 或预览态下遇 `131018` 时自动安全回探 `NOTICE`；
  - **三栏帮助文档中心（`/docs`、`/docs/:slug`）**：`/docs` 命中非空目录树时在当前作用域 `302` 跳转首篇（空树呈现空态引导）；`/docs/:slug` 渲染多级折叠目录（兼容后端合成 `general` 未分类节点）、移动端 `@base-ui/react` 抽屉、安全正文与粘性 TOC；携带 `previewToken` 时捕获目录树接口异常优雅降级为空树，保障站点维护态预览草稿文档不白屏；
  - **公开资料下载（`/downloads`）与品牌单页（`/pages/:slug`）**：`/downloads` 展示文件扩展名/体积/版本与等宽下载次数，点击经同源代理签链并在当前页安全触发下载与局部刷新计数；`/pages/:slug` 提供清爽单栏品牌与合规页面及草稿预览；
  - **站内全文检索（`/search`）**：跨 `PRODUCT`/`CASE`/`NEWS`/`NOTICE`/`DOC` 5 类聚合检索，纯文本摘录经纯 React 安全切片高亮（零 `dangerouslySetInnerHTML`），强制下发 `Cache-Control: private, no-store` 与 `X-Robots-Tag: noindex, nofollow`。

### 5.2 浏览器同源代理交互流与五层防刷商务留资（`/contact`）

- 浏览器端通过 [`app/api/proxy-client.ts`](./app/api/proxy-client.ts) 直连 `Scoped Portal Proxy`（`/s/:siteCode/**` 下自动附 `X-Portal-Site-Code`），`/contact` 路由强制输出 `Cache-Control: private, no-store` 并支持 `leadEnabled=false` 友好关闭态；
- 表单采用 `react-hook-form` + `zod` v4 校验：自动预填 `?product=`、`?type=`（`DEMO`/`LICENSE`/`CUSTOM`/`OTHER`）、`utm_*`、`sourcePage` 与 `sourceLocale`；要求**手机或邮箱至少填一项**且兼容国际 E.164 号码；内置语义隐藏蜜罐字段 `websiteTrap`；
- 图形验证码仅在浏览器挂载后按需懒拉 `GET /portal/captcha`（绝不在 SSR 预拉），直接校验后端返回的 Data URI 前缀渲染且支持点击换图；精准处置 `131012`（清空并自动换图）、`131013`（切关闭态）、`131014`（高亮联系方式）、`131015` 与双形态 `429 Retry-After`（应用层 HTTP `200` + `code=429` 与网关 HTTP `429` 倒计时）、`40003`（10 秒防重）与 `413`（超 `64KB`），提交成功展示雪花流水号（`leadId`）与受理时间回执卡。

### 5.3 权威公网基址（`Canonical Public Origin`）零反射真 SEO 与站点地图

- **权威基址推导（[`app/lib/seo.ts`](./app/lib/seo.ts)）**：严格按 `bootstrap.primaryDomain`（`https://<primaryDomain>`）➔ `PORTAL_PUBLIC_ORIGIN` 推导，两者均空则为 `null`，绝不反射入站 `Host` / `X-Forwarded-Host` 或输出 `127.0.0.1`；
- **全路由原生转义元数据**：所有业务路由经 `buildPortalMeta()` 输出 `<title>`、`description`/`keywords`、Open Graph / Twitter Card、权威 Canonical 与多语种 `hreflang`/`x-default`，以及经 `schema-dts` 强类型构造并通过 React Router 原生 `script:ld+json` 自动转义 `<` 的分路由结构化数据（首页 `Organization`+`WebSite`+条件 `FAQPage`，产品 `SoftwareApplication`，案例 `Article`，新闻公告 `NewsArticle`，文档 `TechArticle`，单页 `WebPage`，列表 `CollectionPage`，留资 `ContactPage`，均附 `BreadcrumbList`）；
- **顶层 Resource Routes（`/sitemap.xml` 与 `/robots.txt`）**：
  - `GET /sitemap.xml`：具备权威公网基址时输出含 `xmlns:xhtml` 的标准 XML Sitemap（覆盖 7 个静态入口与全部已发布条目的精确 `availableLocales` 路径，`public, s-maxage=300, stale-while-revalidate=600` + `Vary: Host`）；缺失权威基址时返回空 `<urlset/>` + `private, no-store`；
  - `GET /robots.txt`：仅当具备权威公网基址且入站主机匹配主域（或无站点主域而显式配置单站 `PORTAL_PUBLIC_ORIGIN`）时开放公开路径并声明 `Sitemap:`；未绑主域、副域名或 `/s/:siteCode/**` 兜底访问默认返回 `Disallow: /` + `private, no-store`，防止分散主域名权重。

---

## 6. 单进程非 root 容器与双工作流 CI / Release

### 6.1 本地容器构建与独立 Compose 启停

```bash
# 复制环境变量模板按需调整（.env 已被 .gitignore 忽略）
cp deploy/compose/.env.example deploy/compose/.env

# 校验 Compose 编排语法
docker compose -f deploy/compose/compose.yaml config

# 源码构建并后台启动（宿主机 http://127.0.0.1:28004 -> 容器内 8080，非 root UID 1001）
docker compose -f deploy/compose/compose.yaml up -d --build

# 验证纯存活健康检查
curl -i http://127.0.0.1:28004/healthz
```

- **镜像边界**：Builder 阶段通过 `pnpm --filter=. deploy --prod --legacy /prod` 剥离全部开发依赖，运行阶段基于 `${BASE_IMAGE_REGISTRY}/library/node:22-alpine` 以 `USER 1001:1001` 启动 `node build/server-entry.mjs`，`HEALTHCHECK` 仅使用 Node 原生 `fetch` 探测 `http://127.0.0.1:8080/healthz`（零 `curl`/`wget` 依赖）。

### 6.2 GitHub Actions 双工作流与生产反代部署手册

- **持续集成（[`.github/workflows/ci.yml`](./.github/workflows/ci.yml)）**：PR 标题校验 ➔ 变更路径短路 ➔ `main` 锁版守卫 ➔ 四合一门禁与生态安全扫描 ➔ `docker-smoke`（真实构建镜像、验证 `/healthz` 返回 `200 ok`、容器进程 UID 为 `1001` 且零残留开发依赖）➔ 终审汇总。
- **自动化发版（[`.github/workflows/release.yml`](./.github/workflows/release.yml)）**：前置门禁 ➔ 打包独立 SSR 部署包（`ateng-solid-portal-web-<tag>.tar.gz` + `checksums.txt`）➔ `git-cliff` 与 GitHub Release ➔ GHCR 双架构（`linux/amd64,linux/arm64`，`provenance: false` / `sbom: false`）➔ 非阻断 `crane v0.22.1` 按 Digest 同步阿里云 ACR ➔ 非阻断 SSH 执行 `${DEPLOY_DIR}/deploy.sh update portal-web`（未启用 `COMPOSE_PROFILES=portal` 时静默退出 `0`）。
- **生产反代、双跳限流与公网签收手册**：详见 [`docs/deployment.md`](./docs/deployment.md)（包含根仓 Compose `profiles: ["portal"]` 启用、Nginx/Caddy HTTPS 配置模板、双跳真实 IP 限流与多租户自定义域名签收清单）。

### 6.3 聚合根工作区联动与单仓白标脱壳（Schema `v1.6`）

- **聚合根工作区全栈脚本**：在聚合根仓可执行 `bash scripts/solid.sh start|stop|status|build|check portal-web`（别名 `portal`，自动校验 `build/server-entry.mjs` 与 `/healthz` `200` 探活），并支持 `bash scripts/solid.sh test all --mode monolith|cloud --suite ext-portal|portal` 运行 32 档黑盒双驱动 E2E。
- **独立单仓白标脱壳**：本仓内置由根仓 `scripts/workspace.sh sync-tools` 单向分发的零依赖脱壳工具（[`scripts/customize.sh`](./scripts/customize.sh) 与 `scripts/customize/adapters/portal-web.mjs`），自动正交探测 `single-portal-web` 上下文，支持 `full` / `brand` 模式改写 `app/config/brand.ts`、`--solid-portal-*` 双态主色围栏、Logo / Favicon 槽位与环境模板（未传 `--portal-origin` 时显式留空以守住零反射 SEO 基线，严格保护 `.env.local` / `.env.*.local` 与 `pnpm-lock.yaml`）：
  ```bash
  bash scripts/customize.sh --mode full --topology single \
    --slug YOUR_SLUG --brand "YOUR_BRAND" --portal-title "YOUR_SITE_TITLE" \
    --primary-color "#0f766e" --dry-run
  ```

---

## 7. 完整环境变量清单与 SSR 错码降级附录

### 7.1 服务端环境变量清单

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `NODE_ENV` | `development`（容器内 `production`） | 运行模式；`production` 加载 `build/` 预编译产物 |
| `PORT` | `28004`（容器内 `8080`） | 监听端口；优先级：`--port/-p` ➔ `PORT` ➔ `VITE_PORT` ➔ `28004` |
| `HOST` | `127.0.0.1`（生产/容器 `0.0.0.0`） | 监听网卡地址（优先级高于 `HOSTNAME`，防 Docker 覆写阻断回环探活） |
| `API_UPSTREAM` | `http://127.0.0.1:28100` | 后端公开门户服务上游基址（兼容 `PORTAL_API_UPSTREAM`） |
| `PORTAL_TRUST_PROXY` | `loopback` | Express `trust proxy` 策略（支持 `loopback`、跳数或可信 CIDR） |
| `PORTAL_CACHE_TTL_MS` | `30000`（开发 `0`） | 三维进程缓存 TTL（毫秒）；设为 `0` 启用每次条件回源 `If-None-Match` |
| `PORTAL_CACHE_MAX_ENTRIES` | `1000` | 三维进程缓存 LRU 最大条目上限 |
| `PORTAL_UPSTREAM_TIMEOUT_MS` | `5000` | 上游 `/portal/**` 请求超时（毫秒；本地存储流式下载放宽至 `60000`） |
| `PORTAL_I18N_TIMEOUT_MS` | `1500` | `ext-i18n` 弱联动拉取超时（毫秒） |
| `PORTAL_PUBLIC_ORIGIN` | 空 | 可选静态公网基址兜底（仅站点未配置主域名时用于 `Canonical Public Origin`） |
| `NODE_OPTIONS` | `--max-old-space-size=256`（容器内） | Node.js 堆内存上限配置 |

### 7.2 全错码 ➔ SSR 状态码与降级矩阵

| 场景 / 后端 `Result.code` | SSR HTTP | 渲染页壳与防跨租户泄漏策略 | 响应头约束 |
| :--- | :---: | :--- | :--- |
| 正常公开页（含首页、列表、详情、文档、下载、单页） | `200` | `Runtime Site Brand` 完整 `PortalShell` | `public, s-maxage=60, stale-while-revalidate=300` · `Vary: Host`（`/s/:siteCode/**` 加 `X-Robots-Tag: noindex, nofollow`） |
| `/search` 站内检索页 | `200` | `Runtime Site Brand` 完整 `PortalShell` + 纯 React 高亮 | `private, no-store` · `X-Robots-Tag: noindex, nofollow` |
| `/contact` 商务留资页 | `200` | `Runtime Site Brand` 完整 `PortalShell` + 客户端懒拉验证码 | `private, no-store`（`/s/:siteCode/**` 加 `X-Robots-Tag: noindex, nofollow`） |
| 有效 `?previewToken=ptk_...` | `200` | `Runtime Site Brand` + 顶部预览横幅（零 Cookie/Storage；默认语种归一返 `302`） | `private, no-store` · `X-Robots-Tag: noindex, nofollow` |
| `131001`（站点不存在/未绑）或 `131003`（租户停用/过期） | `404` | **中性静态 `404`（零租户 `0`、零静态品牌/导航/备案泄漏）** | `private, no-store` · `X-Robots-Tag: noindex, nofollow` |
| `131010`/`131019`（内容缺失）或有效站点下未知路径 | `404` | 当前站点 `Runtime Site Brand` 页壳 `404` + 回首页入口；`131004` 落中性 `404` | `private, no-store` · `X-Robots-Tag: noindex, nofollow` |
| `131018`（预览令牌无效/过期/不匹配） | `403` | 预览失效引导页 + 一键移除 `previewToken` 访问线上版 | `private, no-store` · `X-Robots-Tag: noindex, nofollow` |
| `131002`（站点维护下线） | `503` | `Static Fallback Brand`「站点维护中」专属页 | `private, no-store` · `Retry-After: 300` · `X-Robots-Tag: noindex, nofollow` |
| `/portal/bootstrap` 返 `code: 404` 或上游超时/`5xx`/断连 | `503` | `Static Fallback Brand` 服务暂不可用兜底页 + 刷新重试 | `private, no-store` · `Retry-After: 60` · `X-Robots-Tag: noindex, nofollow` |

---

## 8. 文档与治理导航

- 领域词汇表、部署手册与仓内 ADR：[`CONTEXT.md`](./CONTEXT.md) · [`docs/deployment.md`](./docs/deployment.md) · [`docs/adr/README.md`](./docs/adr/README.md) · [`ADR-0001`](./docs/adr/0001-unified-express-ssr-runtime-and-safe-hast-pipeline.md) · [`ADR-0002`](./docs/adr/0002-seo-zero-reflection-proxy-interactions-and-dual-news-routing.md)
- AI Agent 协作规范与索引：[`AGENTS.md`](./AGENTS.md) · [`llms.txt`](./llms.txt)
- 根仓同步公共规约：[`docs/agents/contracts.md`](./docs/agents/contracts.md) · [`docs/agents/coding-standards.md`](./docs/agents/coding-standards.md) · [`docs/agents/documentation-specification.md`](./docs/agents/documentation-specification.md) · [`docs/agents/foundation-first-gate.md`](./docs/agents/foundation-first-gate.md)
- 社区治理：[`CONTRIBUTING.md`](./CONTRIBUTING.md) · [`SECURITY.md`](./SECURITY.md) · [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md) · [`LICENSE`](./LICENSE)
