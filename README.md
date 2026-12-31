# ateng-solid-portal-web 企业对外官网与多租户 CMS 门户端

> **一句话定位**：**ateng-solid** 全端聚合工作区第 7 独立子仓——基于 React 19 + React Router v8 Framework Mode 真 SSR + Express 5 薄生产 Server 的企业对外官网与多租户 CMS 内容门户安全底盘（宿主机默认端口 **`28004`**，容器内端口 **`8080`**），100% 消费后端纯公开匿名 `/portal/**` 契约，依据 [`ADR-0016`](https://github.com/atengk/ateng-solid/blob/dev/docs/adr/0016-enterprise-portal-react-ssr-and-cms-architecture.md) 永久豁免 `ateng-ui`（`@atengk/*`）与前端 `yalc` 门禁。

---

## 0. 对外契约与底盘能力全景速查矩阵

| 能力域 | 核心模块 / 组件 / 端点 | 路由路径 / 协议边界 | 关键配置项 / 令牌 | 边界防御与错误语义 | 锚定离线测试 (`test/**/*.test.{ts,tsx}`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **薄 Server 与安全头** | `server/{index,app,env,security}.ts` | `GET /healthz` · `/assets/*` · `/{*splat}` | `PORT` · `HOST` · `API_UPSTREAM` · `PORTAL_TRUST_PROXY` | 每请求 16B CSPRNG `cspNonce`、`Cache-Control: no-store` 探活、`/assets/*` 1 年不可变缓存 | `test/server/chassis.test.ts` |
| **受控同源代理** | `server/{host,proxy}.ts` | 白名单 `GET/HEAD` `/portal/**`、`/public/ext/i18n/**`、`/storage/local/download`；`POST /portal/leads` | `PORTAL_TRUST_PROXY`（默认 `loopback`） | `64KB` 请求体硬限（`413`）、拦截 `/admin/**` `/app/**` `/open/**`（`404`）、剥离伪造头与 `Cookie`/`Set-Cookie`、`host:`/`site:` 互斥 | `test/server/proxy-and-routing.test.ts` |
| **共享 4 态路由作用域** | `app/routes.ts` · `app/lib/route-scope.ts` · `app/routes/portal-layout.tsx` | `/` · `/:locale/**` · `/s/:siteCode/**` · `/s/:siteCode/:locale/**` | `portalHref()` · 严格 BCP-47 校验 | 命中动态 `defaultLocale` 返 `301` 归一（保 query）、`/s/:siteCode/**` 与预览加 `noindex, nofollow` | `test/server/proxy-and-routing.test.ts` · `test/server/cache-and-api.test.ts` |
| **三维双模缓存与 12 项契约** | `app/lib/cache.server.ts` · `app/api/{types,errors,client.server}.ts` | 全部 12 项 `/portal/**` 公开接口 | `PORTAL_CACHE_TTL_MS`（`30000` / `0`）· `PORTAL_CACHE_MAX_ENTRIES`（`1000`） | `(siteHostKey, locale, cacheKey)` LRU + Single-Flight + `ETag`/`304`；写/预览/`/search`/错误零缓存 | `test/server/cache-and-api.test.ts` |
| **`ext-i18n` 弱联动** | `app/lib/{i18n,i18n.server}.ts` | `GET /public/ext/i18n/bundle?lang=<locale>` | `PORTAL_I18N_TIMEOUT_MS`（`1500`） | `1.5s` 硬超时 + `60s` 负缓存静默回落内置 `zh-CN`/`en-US` 词典；仅合并 `portal.*` 键 | `test/server/cache-and-api.test.ts` |
| **安全内容管线** | `app/lib/{safe-hast,markdown.server}.ts` · `app/components/SafeMarkdownView.tsx` | SSR `SafeHastRoot` + `toc[]` ➔ 客户端纯 `React.createElement` | `--solid-portal-code-*` · `--shiki-*` | `512KB` 容量护栏、收紧 `rehype-sanitize`、DOM Clobbering 守卫、20 语言单例 Shiki、`SHA-256` 256 篇 LRU、全仓零 `dangerouslySetInnerHTML` | `test/server/markdown-pipeline.test.ts` · `test/components/safe-markdown-view.test.tsx` |
| **防闪烁主题与动态主色** | `app/lib/theme.ts` · `app/root.tsx` · `app/components/ThemeSwitcher.tsx` | `<meta name="color-scheme">` + `<script nonce>` + `<html style>` | `--solid-portal-primary-*` · `solid-portal:color-mode` | 零 SSR Cookie 防 CDN 串缓存；HSL 派生 8 令牌且深色主色暗底对比度 `>= 4.5:1`；`useSyncExternalStore` 跨标签页同步 | `test/server/error-matrix-and-theme.test.ts` · `test/components/portal-shell-and-errors.test.tsx` |
| **站点页壳与全错码降级** | `app/components/{BrandMark,PortalShell,PortalErrorPages}.tsx` · `app/routes/{home,not-found}.tsx` | `200` 公开/预览 · `404` 中性/站点壳 · `403` 预览失效 · `503` 维护/兜底 | `BRAND_CONFIG`（`app/config/brand.ts`） | `131001`/`131003` 中性 `404` 零租户 `0` 泄漏、`131018` `403` 一键退预览、`131002` `503` `Retry-After: 300`、故障 `503` `Retry-After: 60` | `test/server/error-matrix-and-theme.test.ts` · `test/components/portal-shell-and-errors.test.tsx` |
| **容器与治理守卫** | `deploy/docker/Dockerfile` · `deploy/compose/` · `.github/workflows/{ci,release}.yml` · `eslint.config.mjs` · `.githooks/` | `8080 -> 28004` · GHCR + ACR 双架构 | `BASE_IMAGE_REGISTRY` · `APP_PORT` · `NODE_OPTIONS` | 非 root UID `1001`、`pnpm deploy --prod` 零 devDep、Node 原生 `fetch` `/healthz`、ESLint 四条硬禁令 | `test/guards/eslint-bans.test.ts` |

> **当前交付边界说明**：本仓库已完成 `Spec 14B` 独立建仓、SSR 安全底盘、12 项公开契约声明、安全内容管线、响应式页壳、全错码降级与容器/CI 基线；10 类首页结构化业务区块、产品/案例/新闻/文档/下载/搜索/留资业务路由与动态 `sitemap.xml`/`robots.txt` 将在后续 `Spec 14C` 叠加交付。

---

## 1. 模块定位、依赖边界与快速启动

- **引擎真源**：详见 [`package.json`](./package.json)（Node.js `>=22.22.0`，pnpm `>=11.0.0`）。
- **依赖边界**：
  - 唯一无头 UI 原语锁定 `@base-ui/react`，严禁引入 `@atengk/*` 与 `radix-ui` / `@radix-ui/*`；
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
    V["外部访客 / 爬虫"] --> E["Express 5 薄 Server<br/>(/healthz · CSP nonce · Scoped Proxy)"]
    E -->|"GET/HEAD 白名单 / POST leads(≤64KB)<br/>剥离 Cookie 与伪造头"| B["后端 API_UPSTREAM<br/>(/portal/** · /public/ext/i18n/**)"]
    E -->|"SSR 页面请求"| R["React Router v8 SSR<br/>(4 态 Route Scope + 三维双模缓存)"]
    R -->|"互斥 X-Portal-Host / X-Portal-Site-Code"| B
    R -->|"Markdown 原文 (≤512KB)"| M["Safe Content Pipeline<br/>(rehype-sanitize + 单例 Shiki -> SafeHastRoot)"]
    M -->|"纯 React.createElement<br/>零 dangerouslySetInnerHTML"| H["流式 SSR HTML<br/>(零 Cookie color-scheme + HSL 动态主色)"]
```

---

## 3. 多租户安全接入、缓存与路由底盘

### 3.1 `PORTAL_TRUST_PROXY`、受控同源代理与互斥站点解析

- **专属配置**（服务端运行期变量，严禁添加 `VITE_` 前缀）：
  ```env
  API_UPSTREAM=http://127.0.0.1:28100
  PORTAL_TRUST_PROXY=loopback
  ```
- **核心契约与边界防御**：
  - 仅在来源连接命中 `PORTAL_TRUST_PROXY`（默认 `loopback`）时采信 `X-Forwarded-Host` / `X-Forwarded-Proto` / `X-Forwarded-For`，公网直连伪造头直接忽略；
  - `Scoped Portal Proxy` 仅放行 `GET`/`HEAD` 访问 `/portal/**`、`/public/ext/i18n/**`、`/storage/local/download` 与 `POST /portal/leads`（请求体硬上限 `64KB`，超限返 `413`），`/admin/**`、`/app/**`、`/open/**`、`/actuator/**` 直接返 `404`；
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
  - `app/routes.ts` 单源生成 4 态作用域，所有站内链接经 `portalHref()` 统一拼装；显式携带等于站点动态 `defaultLocale` 的语种前缀时服务端返回 `301` 永久重定向至无前缀规范路径（保留查询串）；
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

### 4.2 零 SSR Cookie 防闪烁三态主题与 HSL 动态主色

- **核心机制与边界**：
  - 服务端 `<meta name="color-scheme">` 与 `<html data-theme>` 仅读取站点 `defaultColorMode`，绝不读访客 `Cookie` 污染 CDN `Vary: Host` 公共缓存；
  - 紧跟 `<meta name="color-scheme">` 输出携带每请求 `cspNonce` 的静态首绘前脚本同步访客 `localStorage`（`solid-portal:color-mode`）偏好，消除闪烁；
  - `buildRuntimeBrandStyle(themePrimaryColor)` 对合法 `#RRGGBB` 主色派生浅/深 8 项 `--solid-portal-primary-*` 自定义属性注入 `<html style>`，深色主色自动提亮并校验暗底对比度 `>= 4.5:1`，空值或非法值平滑回落 Precision Slate & Cobalt 默认色板。

---

## 5. 单进程非 root 容器与双工作流 CI / Release

### 5.1 本地容器构建与独立 Compose 启停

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

### 5.2 GitHub Actions 双工作流

- **持续集成（[`.github/workflows/ci.yml`](./.github/workflows/ci.yml)）**：PR 标题校验 ➔ 变更路径短路 ➔ `main` 锁版守卫 ➔ 四合一门禁与生态安全扫描 ➔ `docker-smoke`（真实构建镜像、验证 `/healthz` 返回 `200 ok`、容器进程 UID 为 `1001` 且零残留开发依赖）➔ 终审汇总。
- **自动化发版（[`.github/workflows/release.yml`](./.github/workflows/release.yml)）**：前置门禁 ➔ 打包独立 SSR 部署包（`ateng-solid-portal-web-<tag>.tar.gz` + `checksums.txt`）➔ `git-cliff` 与 GitHub Release ➔ GHCR 双架构（`linux/amd64,linux/arm64`，`provenance: false` / `sbom: false`）➔ 非阻断 `crane v0.22.1` 按 Digest 同步阿里云 ACR ➔ 非阻断 SSH 执行 `${DEPLOY_DIR}/deploy.sh update portal-web`。

---

## 6. 完整环境变量清单与 SSR 错码降级附录

### 6.1 服务端环境变量清单

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `NODE_ENV` | `development`（容器内 `production`） | 运行模式；`production` 加载 `build/` 预编译产物 |
| `PORT` | `28004`（容器内 `8080`） | 监听端口；优先级：`--port/-p` ➔ `PORT` ➔ `VITE_PORT` ➔ `28004` |
| `HOST` | `127.0.0.1`（生产/容器 `0.0.0.0`） | 监听网卡地址（优先级高于 `HOSTNAME`，防 Docker 覆写阻断回环探活） |
| `API_UPSTREAM` | `http://127.0.0.1:28100` | 后端公开门户服务上游基址（兼容 `PORTAL_API_UPSTREAM`） |
| `PORTAL_TRUST_PROXY` | `loopback` | Express `trust proxy` 策略（支持 `loopback`、跳数或可信 CIDR） |
| `PORTAL_CACHE_TTL_MS` | `30000`（开发 `0`） | 三维进程缓存 TTL（毫秒）；设为 `0` 启用每次条件回源 `If-None-Match` |
| `PORTAL_CACHE_MAX_ENTRIES` | `1000` | 三维进程缓存 LRU 最大条目上限 |
| `PORTAL_UPSTREAM_TIMEOUT_MS` | `5000` | 上游 `/portal/**` 请求超时（毫秒） |
| `PORTAL_I18N_TIMEOUT_MS` | `1500` | `ext-i18n` 弱联动拉取超时（毫秒） |
| `PORTAL_PUBLIC_ORIGIN` | 空 | 可选静态公网基址兜底（仅站点未配置主域名时使用） |
| `NODE_OPTIONS` | `--max-old-space-size=256`（容器内） | Node.js 堆内存上限配置 |

### 6.2 全错码 ➔ SSR 状态码与降级矩阵

| 场景 / 后端 `Result.code` | SSR HTTP | 渲染页壳与防跨租户泄漏策略 | 响应头约束 |
| :--- | :---: | :--- | :--- |
| 正常公开页 | `200` | `Runtime Site Brand` 完整 `PortalShell` | `public, s-maxage=60, stale-while-revalidate=300` · `Vary: Host`（`/s/:siteCode/**` 加 `X-Robots-Tag: noindex, nofollow`） |
| 有效 `?previewToken=ptk_...` | `200` | `Runtime Site Brand` + 顶部预览横幅（零 Cookie/Storage） | `private, no-store` · `X-Robots-Tag: noindex, nofollow` |
| `131001`（站点不存在/未绑）或 `131003`（租户停用/过期） | `404` | **中性静态 `404`（零租户 `0`、零静态品牌/导航/备案泄漏）** | `private, no-store` · `X-Robots-Tag: noindex, nofollow` |
| `131010`/`131019`（内容缺失）或有效站点下未知路径 | `404` | 当前站点 `Runtime Site Brand` 页壳 `404` + 回首页入口；`131004` 落中性 `404` | `private, no-store` · `X-Robots-Tag: noindex, nofollow` |
| `131018`（预览令牌无效/过期/不匹配） | `403` | 预览失效引导页 + 一键移除 `previewToken` 访问线上版 | `private, no-store` · `X-Robots-Tag: noindex, nofollow` |
| `131002`（站点维护下线） | `503` | `Static Fallback Brand`「站点维护中」专属页 | `private, no-store` · `Retry-After: 300` · `X-Robots-Tag: noindex, nofollow` |
| `/portal/bootstrap` 返 `code: 404` 或上游超时/`5xx`/断连 | `503` | `Static Fallback Brand` 服务暂不可用兜底页 + 刷新重试 | `private, no-store` · `Retry-After: 60` · `X-Robots-Tag: noindex, nofollow` |

---

## 7. 文档与治理导航

- 领域词汇表与仓内 ADR：[`CONTEXT.md`](./CONTEXT.md) · [`docs/adr/README.md`](./docs/adr/README.md) · [`ADR-0001`](./docs/adr/0001-unified-express-ssr-runtime-and-safe-hast-pipeline.md)
- AI Agent 协作规范与索引：[`AGENTS.md`](./AGENTS.md) · [`llms.txt`](./llms.txt)
- 根仓同步公共规约：[`docs/agents/contracts.md`](./docs/agents/contracts.md) · [`docs/agents/coding-standards.md`](./docs/agents/coding-standards.md) · [`docs/agents/documentation-specification.md`](./docs/agents/documentation-specification.md) · [`docs/agents/foundation-first-gate.md`](./docs/agents/foundation-first-gate.md)
- 社区治理：[`CONTRIBUTING.md`](./CONTRIBUTING.md) · [`SECURITY.md`](./SECURITY.md) · [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md) · [`LICENSE`](./LICENSE)
