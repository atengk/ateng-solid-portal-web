# ateng-solid-portal-web

**ateng-solid** 官方对外企业官网与多租户 CMS 内容发布门户独立子仓（React 19 + React Router v8 Framework Mode 真 SSR + Express 5 薄生产 Server，默认端口 **`28004`**，容器内端口 **`8080`**）。

> 本仓库遵循 [`ADR-0016`](https://github.com/atengk/ateng-solid/blob/dev/docs/adr/0016-enterprise-portal-react-ssr-and-cms-architecture.md) 永久不引入 Vue 生态 `ateng-ui`（`@atengk/*`），显式豁免前端 `yalc` 门禁，并与 `ateng-solid-desktop` 保持跨端零私有前端共享包；100% 消费纯公开匿名 `/portal/**` 契约，彻底废止第三套 `satoken-portal` 账号体系。

---

## 1. 环境基线

- **Node.js**：`>=22.22.0`
- **pnpm**：`>=11.0.0`（锁定 `pnpm@11.21.0`）

---

## 2. 常用命令

```bash
# 安装依赖
pnpm install

# 启动本地开发服务（单一 Express 5 + Vite middlewareMode，默认 http://127.0.0.1:28004）
pnpm dev

# 生成路由类型并执行 TypeScript 严格检查
pnpm typecheck

# 执行 ESLint 10（含四条生态与内容安全硬禁令）
pnpm lint

# 执行离线 Vitest 单测
pnpm test

# 构建 React Router SSR 产物并预编译零 devDep 纯 ESM 服务入口（build/server-entry.mjs）
pnpm build

# 启动生产 SSR 服务（默认 28004，支持 --port 覆盖）
pnpm start
```

---

## 3. 核心架构与安全红线

- **单一 Express 5 入口三态同源**：开发态（Vite `middlewareMode`）、本地预览与容器生产态共享同一套 `/healthz` 纯存活探针、不可变静态资源缓存、每请求 CSPRNG `cspNonce` 安全响应头与受控代理管线。
- **四条 ESLint 硬禁令**：① 禁 `@atengk/*`；② 禁 `radix-ui`/`@radix-ui/*`（唯一无头原语 `@base-ui/react`）；③ 全仓零例外禁 `dangerouslySetInnerHTML`；④ 禁客户端代码导入 `*.server` / `server/**`。
- **环境变量隔离**：`API_UPSTREAM`、`PORTAL_TRUST_PROXY` 等服务端配置严禁冠以 `VITE_` 前缀；本地私有覆写使用 `.env.local`（严禁入库）。

---

## 4. 导航

- AI Agent 子仓规范：[`AGENTS.md`](./AGENTS.md) · [`llms.txt`](./llms.txt)
- 根工作区公共规约副本：[`docs/agents/contracts.md`](./docs/agents/contracts.md) · [`docs/agents/coding-standards.md`](./docs/agents/coding-standards.md) · [`docs/agents/documentation-specification.md`](./docs/agents/documentation-specification.md)
- 贡献与安全披露：[`CONTRIBUTING.md`](./CONTRIBUTING.md) · [`SECURITY.md`](./SECURITY.md) · [`LICENSE`](./LICENSE)
