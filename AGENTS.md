# ateng-solid-portal-web 开发与 AI Agent 协作规范 (AGENTS.md)

本仓库为 **ateng-solid** 全端聚合工作区的第 7 独立子仓——对外企业官网与多租户 CMS 内容门户端（React 19 + React Router v8 Framework Mode 真 SSR + Express 5 薄 Server，默认端口 `28004`，容器内端口 `8080`）。

---

## 1. 不可妥协红线

1. **生态隔离与前端底座豁免（`ADR-0016`）**：永久不引入 `@atengk/*`（`ateng-ui`）与 `radix-ui`/`@radix-ui/*`（无头原语唯一锁定 `@base-ui/react`），显式豁免前端 `yalc` 门禁，并与 `ateng-solid-desktop` 严守跨端零私有前端共享包。
2. **全仓零 `dangerouslySetInnerHTML`**：所有正文内容必须在服务端经安全管线清洗并编译为安全结构化节点输出，ESLint 全仓零例外拦截 `dangerouslySetInnerHTML` 与客户端导入 `*.server`/`server/**`。
3. **纯公开匿名边界与防串站**：100% 消费 `/portal/**` 公开端点（废止 `satoken-portal`），严禁向公网开放裸 `X-Tenant-Id`；严禁将服务端运行期变量（`API_UPSTREAM`、`PORTAL_TRUST_PROXY` 等）冠以 `VITE_` 前缀。
4. **公共规约单源同步**：`docs/agents/{contracts,foundation-first-gate,coding-standards,documentation-specification}.md` 由根仓 `bash scripts/workspace.sh sync-rules` 单向同步，严禁直接修改子仓副本。
5. **双分支与验证时机**：统一 `main`（只读发布）+ `dev`（日常开发）与 Conventional Commits；日常增量修改留工作区，推送远端前统一执行四合一门禁（`pnpm typecheck && pnpm lint && pnpm test && pnpm build`）。

---

## 2. 目录分层

- `server/`：统一 Express 5 入口（`env.ts`、`security.ts`、`app.ts`、`index.ts`），构建期预编译为 `build/server-entry.mjs`。
- `app/`：React Router v8 SSR 应用源码（`config/brand.ts` 静态兜底品牌单源、`styles/tokens.css` `--solid-portal-*` 与换色围栏、`lib/context.server.ts` 服务端请求上下文键、`routes/`）。
- `test/`：离线 Vitest 测试（Node 环境 Express 进程内测试与 `happy-dom` 组件测试）。
- `scripts/`：构建预编译（`build-server.mjs`）、标准化提交（`commit.sh`）与零副作用发版（`release.sh`）。

---

## 3. 必读规约

- [`docs/agents/contracts.md`](./docs/agents/contracts.md)
- [`docs/agents/coding-standards.md`](./docs/agents/coding-standards.md)
- [`docs/agents/documentation-specification.md`](./docs/agents/documentation-specification.md)
- [`docs/agents/foundation-first-gate.md`](./docs/agents/foundation-first-gate.md)
