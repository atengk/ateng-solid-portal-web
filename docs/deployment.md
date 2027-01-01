# ateng-solid-portal-web 生产部署、双跳反代、多租户域名与公网签收手册

本手册面向将 `ateng-solid-portal-web`（React 19 + React Router v8 Framework Mode 真 SSR + Express 5）部署至生产环境的研发与运维人员，涵盖单应用容器部署、根仓全栈 Compose `profiles: ["portal"]` 按需启停、外层 HTTPS 反代（Nginx / Caddy）模板、双跳真实访客 IP 限流配置、多租户自定义域名 DNS / TLS 绑定、单仓白标脱壳以及公网环境非阻塞人工签收清单。

> 精确引擎与依赖版本以 [`../package.json`](../package.json) 为准；本文所有示例凭据与域名均使用大写语义占位符，严禁向 Git 仓库提交真实密钥或本地私有配置。

---

## 1. 部署前置要求与零秘密入库红线

- **运行环境**：生产容器基于 `${BASE_IMAGE_REGISTRY}/library/node:22-alpine` 单进程非 root（UID `1001`）镜像，默认堆内存上限 `NODE_OPTIONS=--max-old-space-size=256`，容器内监听 `0.0.0.0:8080`，宿主机默认映射端口 **`28004`**（`ADR-0009`）。
- **后端依赖**：门户端零直连数据库与 Redis，仅经 `API_UPSTREAM` 消费后端 `ateng-solid-ext-portal` 公开匿名契约（`/portal/**`、`/public/ext/i18n/**`、`/storage/local/download`）；生产上线前须确保后端已启用 `SOLID_EXT_PORTAL_ENABLED=true`。
- **生产媒体域名 Fail-Fast 守卫**：当后端处于 `prod` Profile 且启用 `ext-portal` 时，若开启公开媒体直链，后端 `ExtPortalProdFailFastGuard` 要求 `SOLID_EXT_PORTAL_PUBLIC_BASE_URL` 必须配置为合法 `https://` 公网基址（禁止 `http://` 或 `localhost`）。
- **本地私有配置严禁入库**：以下文件已受 [`.gitignore`](../.gitignore) 与 [`.githooks/`](../.githooks) 硬拦截，仅在部署机或本地按需创建：
  - `.env.local`、`.env.development.local`、`.env.production.local`
  - `deploy/compose/.env`

---

## 2. 容器部署模式

### 2.1 子仓单应用独立部署（独立节点或对接既有后端）

适用于将门户端独立部署于边缘计算节点、独立云主机或对接既有后端网关：

```bash
# 1. 复制容器环境变量模板并按生产环境填写
cp deploy/compose/.env.example deploy/compose/.env

# 2. 校验编排语法
docker compose -f deploy/compose/compose.yaml config

# 3. 启动或构建并后台运行（宿主机 127.0.0.1:28004 或 0.0.0.0:28004 -> 容器 8080）
docker compose -f deploy/compose/compose.yaml up -d

# 4. 验证容器纯存活健康检查
curl -fsS http://127.0.0.1:28004/healthz
```

关键环境变量参考（真源见 [`../deploy/compose/.env.example`](../deploy/compose/.env.example)）：

```ini
# 国内镜像加速可切换阿里云 ACR 成都源
APP_IMAGE=registry.cn-chengdu.aliyuncs.com/atengk/ateng-solid-portal-web:latest
APP_PORT=28004
TZ=Asia/Shanghai
API_UPSTREAM=http://YOUR_BACKEND_INTERNAL_HOST:28100
# 前置外层 HTTPS Nginx / Caddy 转发时，改为可信反代跳数（如 1）或反代内网 CIDR
PORTAL_TRUST_PROXY=1
PORTAL_CACHE_TTL_MS=30000
PORTAL_CACHE_MAX_ENTRIES=1000
PORTAL_UPSTREAM_TIMEOUT_MS=5000
PORTAL_I18N_TIMEOUT_MS=1500
# 多租户站群请保持留空（由后端 primaryDomain 决定 Canonical）；单站静态兜底时可填根基址
PORTAL_PUBLIC_ORIGIN=
NODE_OPTIONS=--max-old-space-size=256
```

### 2.2 根仓全栈 Compose 按需启用（`profiles: ["portal"]`）

根仓 `deploy/compose/compose.yaml`（单体）与 `deploy/compose/compose.cloud.yaml`（Cloud 微服务）默认仅为 `portal-web` 声明 **`profiles: ["portal"]`**，使纯后台部署继续守住 4G 云主机内存预算。

在服务器根仓部署目录的 `.env` 中**成对启用**以下两项即可激活门户容器：

```ini
# 1. 激活 Compose portal Profile（多 Profile 用逗号分隔，如 portal,document-convert）
COMPOSE_PROFILES=portal

# 2. 开启后端 ext-portal 扩展（主开关真源为 SOLID_EXT_PORTAL_ENABLED）
SOLID_EXT_PORTAL_ENABLED=true
# 生产公开媒体公网 HTTPS 基址（对象存储 CDN 或反代 HTTPS 域名）
SOLID_EXT_PORTAL_PUBLIC_BASE_URL=https://YOUR_MEDIA_CDN_DOMAIN

# 3. 门户容器运行期参数
PORTAL_WEB_TAG=latest
PORTAL_WEB_PORT=28004
PORTAL_NODE_OPTS=--max-old-space-size=256
PORTAL_TRUST_PROXY=1
PORTAL_PUBLIC_ORIGIN=
```

使用根仓统一生命周期脚本启停与更新：

```bash
# 全栈启动（已配置 COMPOSE_PROFILES=portal 时自动拉起后端、管理端与 portal-web）
./deploy.sh start

# 仅滚动更新门户容器
./deploy.sh update portal-web

# 查看门户日志与容器状态
./deploy.sh logs -f -n 100 portal-web
./deploy.sh status portal-web
```

- **`deploy.sh` Profile 感知守卫说明**：
  - 未启用 `COMPOSE_PROFILES=portal` 且宿主机未运行 `ateng-solid-portal-web` 容器时，执行 `./deploy.sh update portal-web` 会打印提示并**静默返回 `0`**，确保 [`.github/workflows/release.yml`](../.github/workflows/release.yml) 远端自动更新不会在纯后台服务器上误拉起门户容器或误报失败；
  - 未启用 `COMPOSE_PROFILES=portal` 时执行 `./deploy.sh start|restart|pull portal-web` 将被主动拦截（退出码 `1`）并输出 `.env` 补齐指引；
  - 若下游项目通过脚手架脱壳选择“纯后端 + 门户（`adminWebVariant=none`）”独留门户形态，生成的根仓 Compose 会自动移除 `profiles: ["portal"]` 与 Profile 守卫，可直接 `./deploy.sh start` 一步拉起全栈。

---

## 3. 外层 HTTPS 反向代理与双跳真实访客 IP 限流

### 3.1 双跳代理链路与信任配置矩阵

生产公网请求遵循两跳转发链路，必须逐跳正确配置代理信任，否则后端留资限流与防爆破会将全部公网访客归入同一容器内网 IP 桶：

```mermaid
flowchart LR
    U["公网访客 / 搜索引擎爬虫<br/>(Real Client IP)"] -->|"HTTPS :443"| EDGE["第一跳：外层 HTTPS 反代<br/>(Nginx / Caddy / 云 SLB)"]
    EDGE -->|"HTTP 127.0.0.1:28004<br/>透传 Host / X-Forwarded-*"| SSR["第二跳：portal-web SSR 容器<br/>(PORTAL_TRUST_PROXY=1 或外层 CIDR)"]
    SSR -->|"Docker 内网 HTTP :28100<br/>透传 X-Forwarded-For / X-Portal-Host"| API["后端服务<br/>(单体 server / Cloud gateway)"]
```

| 部署形态 | 外层反代（Nginx / Caddy） | 门户 SSR 容器（`portal-web`） | 后端服务（单体 `server` / Cloud `gateway`） |
| :--- | :--- | :--- | :--- |
| **单体模式（`DEPLOY_MODE=monolith`）** | 设置 `Host`、`X-Forwarded-Host`、`X-Forwarded-Proto https`、`X-Forwarded-For $proxy_add_x_forwarded_for` | `PORTAL_TRUST_PROXY=1`（或外层反代精确 IP / CIDR） | `SOLID_TRUSTED_PROXIES` 填入**外层 Nginx IP 与 Docker Compose 网桥 CIDR**（逗号分隔，例如 `127.0.0.1/32,172.16.0.0/12`） |
| **Cloud 微服务模式（`DEPLOY_MODE=cloud`）** | 同上 | `PORTAL_TRUST_PROXY=1`（或外层反代精确 IP / CIDR） | `SOLID_GATEWAY_TRUSTED_PROXY_COUNT=2`（外层 HTTPS 反代 + `portal-web` SSR 共两跳；若前端还经一层云 SLB/WAF，则按实际跳数递增为 `3`） |

> 安全提示：宿主机端口建议收紧 `BIND_HOST=127.0.0.1`（避免绕过外层 HTTPS 反代直连 `28004`），后端 `SERVER_BIND_HOST=127.0.0.1` 严禁直接暴露至公网。

### 3.2 外层 Nginx 参考配置（支持多租户多域名 HTTPS）

```nginx
map $http_x_forwarded_proto $portal_forwarded_proto {
    default $scheme;
    https   https;
}

upstream portal_ssr_upstream {
    server 127.0.0.1:28004;
    keepalive 32;
}

server {
    listen 80;
    listen [::]:80;
    server_name YOUR_PORTAL_DOMAIN YOUR_TENANT_DOMAIN_2;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name YOUR_PORTAL_DOMAIN YOUR_TENANT_DOMAIN_2;

    ssl_certificate     /etc/nginx/certs/YOUR_PORTAL_DOMAIN.fullchain.pem;
    ssl_certificate_key /etc/nginx/certs/YOUR_PORTAL_DOMAIN.privkey.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;

    # 与门户受控代理留资与下载边界对齐
    client_max_body_size 1m;

    # 不可变哈希静态资源直通长缓存
    location /assets/ {
        proxy_pass http://portal_ssr_upstream;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-Proto $portal_forwarded_proto;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        expires 365d;
        add_header Cache-Control "public, max-age=31536000, immutable";
    }

    # 公开资料大文件流式下载（与门户代理 60s 超时对齐，关闭缓冲防内存飙升）
    location = /storage/local/download {
        proxy_pass http://portal_ssr_upstream;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-Proto $portal_forwarded_proto;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_buffering off;
        proxy_read_timeout 65s;
    }

    # 全量 SSR 路由、/sitemap.xml、/robots.txt 与 /portal/** 受控同源代理
    location / {
        proxy_pass http://portal_ssr_upstream;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-Proto $portal_forwarded_proto;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_read_timeout 15s;
    }
}
```

### 3.3 外层 Caddy 参考配置（自动 ACME 签发多租户 TLS 证书）

```caddyfile
YOUR_PORTAL_DOMAIN, YOUR_TENANT_DOMAIN_2 {
    encode zstd gzip

    reverse_proxy 127.0.0.1:28004 {
        header_up Host {http.request.host}
        header_up X-Forwarded-Host {http.request.host}
        header_up X-Forwarded-Proto https
        flush_interval -1
        transport http {
            read_timeout 65s
        }
    }
}
```

---

## 4. 多租户自定义域名 DNS / TLS 与 SEO 权重收敛

1. **DNS 解析**：将各业务租户的主域名（如 `www.YOUR_TENANT_A.example`）与副域名（如 `YOUR_TENANT_A.example`）以 `A` / `AAAA` 或 `CNAME` 记录指向外层 HTTPS 反代公网入口。
2. **后台绑定主/副域名**：在管理后台「门户管理 -> 站点配置」绑定租户主域名并勾选主域（`primaryDomain`）；副域名按需绑定但不设为主域。
3. **自动 SEO 与安全收敛行为**（零人工改 Nginx 规则即可生效）：
   - **主域名**：全路由输出 `https://<primaryDomain>/...` 权威 Canonical 与 `hreflang`、`/sitemap.xml` 输出该租户全部已发布多语种条目、`/robots.txt` 放行公开路径并声明 `Sitemap:`；
   - **副域名**：页面 Canonical 自动指向主域名，且 `/robots.txt` 自动返回 `Disallow: /` 避免分散主域名搜索权重（建议同时在外层反代配置副域 `301` 跳主域）；
   - **未绑定域名或停用租户**：门户 SSR 强制返回**中性静态 `404`**（`Cache-Control: private, no-store`、`X-Robots-Tag: noindex, nofollow`），零反射入站 `Host`、零泄漏平台默认租户品牌与导航。

---

## 5. 本地工作区联调、32 档 E2E 与单仓白标脱壳

```bash
# 1. 在聚合根工作区启停与检查门户端（默认端口 28004，自动执行 /healthz 二次探活）
bash scripts/solid.sh start portal-web
bash scripts/solid.sh status portal-web
bash scripts/solid.sh build portal-web --with-tests

# 2. 在聚合根工作区运行门户 32 档黑盒 E2E（单体 / Cloud 双态）
bash scripts/solid.sh test all --mode monolith --suite ext-portal
bash scripts/solid.sh test all --mode monolith --suite portal
bash scripts/solid.sh test all --mode cloud --suite portal

# 3. 独立单仓白标脱壳（Schema v1.6；full 模式未传 --portal-origin 默认留空守住零反射 SEO）
bash scripts/customize.sh --mode full --topology single \
  --slug YOUR_SLUG --brand "YOUR_BRAND" --portal-title "YOUR_SITE_TITLE" \
  --primary-color "#0f766e" --logo ./YOUR_LOGO.png --favicon ./YOUR_FAVICON.png --dry-run
```

---

## 6. 公网生产环境非阻塞人工签收清单

自动化离线四合一门禁与 32 档黑盒 E2E 闭环后，依赖真实公网域名、HTTPS 证书、CDN 与搜索引擎站长平台的验收项按以下清单人工签收：

- [ ] **双跳 HTTPS 反代与真实访客 IP 限流实测**：部署外层 Nginx / Caddy（TLS 终止并透传 `Host`、`X-Forwarded-Host`、`X-Forwarded-Proto`、`X-Forwarded-For`）➔ `portal-web` 容器（`PORTAL_TRUST_PROXY` 指向外层反代）➔ 后端（Cloud `SOLID_GATEWAY_TRUSTED_PROXY_COUNT=2` / 单体 `SOLID_TRUSTED_PROXIES` 含反代与网桥 CIDR），以两台不同公网 IP 设备验证留资限流互不误伤、同一设备突发精准命中 `429`。
- [ ] **多租户真实域名 DNS / TLS 与副域名权重收敛**：为两个生产租户绑定独立公网主域名与 1 个副域名，验证独立主域名各自返回正确品牌、Canonical 与 `sitemap.xml`，副域名自动返回 `robots.txt Disallow: /` 且 Canonical 指向主域名，未绑定泛解析域名返回中性 `404`。
- [ ] **生产容器 `profiles: ["portal"]` 按需启停与发版钩子验证**：分别在未设与已设 `COMPOSE_PROFILES=portal` 的服务器上执行 `./deploy.sh update portal-web`，核验未启用环境静默跳过退出 `0`、启用环境无损滚动更新且 `/healthz` 健康探针稳定 `healthy`（内存驻留低于 `256MB` 堆预算）。
- [ ] **搜索引擎与社媒卡片真实抓取验收**：使用 Google Search Console / Bing Webmaster / 百度资源平台提交 `/sitemap.xml` 校验收录无错，使用 Rich Results Test 校验 `Organization` / `WebSite` / `FAQPage` / `SoftwareApplication` / `NewsArticle` / `TechArticle` 结构化数据，使用微信 / 飞书 / X 分享卡片实测 OG 标题、摘要与封面图公网可达。
- [ ] **公开媒体对象存储公网 CDN 与 50MB 大文件并发下载压测**：切换生产 S3 / OSS 驱动并配 `HTTPS` `SOLID_EXT_PORTAL_PUBLIC_BASE_URL` 校验 `ExtPortalProdFailFastGuard` 通过，实测公网大体积白皮书下载稳定且容器堆内存无飙升。
