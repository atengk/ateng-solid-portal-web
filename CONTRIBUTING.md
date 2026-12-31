# 贡献指南 (Contributing Guide)

感谢你参与 `ateng-solid-portal-web` 企业官网与多租户 CMS 内容门户端（React 19 + React Router v8 SSR）的研发与贡献！

---

## 1. 分支与开发模型

本仓库统一遵循 **`main`（稳定发布只读）+ `dev`（活跃开发）双分支** 模型：

1. 激活本地 Git Hooks（含 `commit-msg`、`pre-commit` 与 `pre-push`）并基于 `dev` 拉取分支：
   ```bash
   git config core.hooksPath .githooks
   git checkout dev
   git pull origin dev
   git checkout -b feat/your-feature-name
   ```
2. 开发前请阅读 [`AGENTS.md`](./AGENTS.md) 与 [`docs/agents/contracts.md`](./docs/agents/contracts.md)；
3. 推送前执行四合一质量门禁：
   ```bash
   pnpm typecheck
   pnpm lint
   pnpm test
   pnpm build
   ```
4. 向本仓库 `dev` 分支发起 **Pull Request**。

---

## 2. Commit 提交规范

统一遵循 Conventional Commits：`<type>(<scope>): <清晰中文描述>`（推荐 `scope`：`init`、`server`、`proxy`、`ssr`、`cache`、`content`、`theme`、`shell`、`seo`、`docker`、`ci`、`docs`）。

```bash
git add <file-path>
bash scripts/commit.sh -t feat -s server -m "完善受控同源代理头净化边界" -y
```

---

## 3. Pull Request 与安全红线

- 严禁引入 Vue 生态 `@atengk/*` 与 `radix-ui` / `@radix-ui/*`（无头原语唯一锁定 `@base-ui/react`）；
- 全仓零例外严禁使用 `dangerouslySetInnerHTML`，严禁在客户端代码导入 `*.server` 或 `server/**` 模块；
- 严禁提交 `.env.local`、`.env.*.local`、`*.key`、`*.pem`、`*.p12`、`*.pfx` 等私有配置或签名凭据；
- 严禁将后端内网回源地址（`API_UPSTREAM`）等服务端环境变量冠以 `VITE_` 公开前缀；
- PR 标题须符合 Conventional Commits，推荐 **Squash and merge** 合入 `dev`。

---

## 4. 发版流程

仅允许在干净同步的 `main` 分支通过 `bash scripts/release.sh` 发起发版（由宿主 Node 零副作用更新 `package.json` 版本号并触发双架构容器镜像与 Release 流水线）。
