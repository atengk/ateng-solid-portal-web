# ==============================================================================
# ateng-solid-portal-web 单进程非 root Node 22 多阶段构建 Dockerfile
# 遵循 ADR-0012 / ADR-0016：
#   1. Builder 阶段锁定 pnpm 版本执行冻结安装、SSR 构建与 pnpm deploy --prod 剥离开发依赖；
#   2. 运行阶段基于参数化官方 node:22-alpine 创建非 root 用户 portal (UID/GID 1001)；
#   3. 监听容器内 8080 端口，使用 Node 原生 fetch 探测 /healthz（零 curl/wget 依赖）。
# ==============================================================================
ARG BASE_IMAGE_REGISTRY=docker.io
ARG NODE_IMAGE_TAG=22-alpine
ARG PNPM_REGISTRY=https://registry.npmjs.org
ARG PNPM_VERSION=11.21.0

FROM --platform=$BUILDPLATFORM ${BASE_IMAGE_REGISTRY}/library/node:${NODE_IMAGE_TAG} AS builder

ARG PNPM_REGISTRY
ARG PNPM_VERSION

ENV CI="true" \
    PNPM_HOME="/pnpm" \
    PATH="/pnpm:${PATH}"

WORKDIR /workspace

RUN npm --registry="${PNPM_REGISTRY}" install -g "pnpm@${PNPM_VERSION}" \
    && pnpm config set registry "${PNPM_REGISTRY}"

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --registry="${PNPM_REGISTRY}"

COPY . ./
RUN pnpm run build \
    && pnpm --filter=. deploy --prod --legacy /prod

# 运行阶段：单进程非 root (UID/GID 1001) 零开发依赖 Node 22 运行镜像
FROM ${BASE_IMAGE_REGISTRY}/library/node:${NODE_IMAGE_TAG} AS runtime

LABEL org.opencontainers.image.title="ateng-solid-portal-web" \
      org.opencontainers.image.description="ateng-solid 企业对外官网与多租户 CMS 内容门户端 (React 19 + React Router v8 SSR)" \
      org.opencontainers.image.licenses="Apache-2.0"

ENV NODE_ENV="production" \
    PORT="8080" \
    HOST="0.0.0.0" \
    HOSTNAME="0.0.0.0" \
    NODE_OPTIONS="--max-old-space-size=256" \
    API_UPSTREAM="http://127.0.0.1:28100" \
    PORTAL_TRUST_PROXY="loopback"

WORKDIR /app

RUN addgroup -g 1001 -S portal \
    && adduser -u 1001 -S -G portal -h /app -s /sbin/nologin portal \
    && chown 1001:1001 /app

COPY --from=builder --chown=1001:1001 /prod/package.json ./package.json
COPY --from=builder --chown=1001:1001 /prod/node_modules ./node_modules
COPY --from=builder --chown=1001:1001 /workspace/build ./build

USER 1001:1001

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||'8080')+'/healthz').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

CMD ["node", "build/server-entry.mjs"]
