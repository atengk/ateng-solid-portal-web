# 架构决策记录索引 (Architecture Decision Records)

本目录记录 `ateng-solid-portal-web` 子仓内部同时满足「高反转成本 + 缺上下文令人费解 + 存在真实权衡」的关键架构决策；跨端与全工作区级决策（如 `ADR-0009`、`ADR-0012`、`ADR-0016`）归属根仓 `docs/adr/`。

| 编号 | 决策标题 | 状态 | 日期 |
| :--- | :--- | :---: | :--- |
| [ADR-0001](./0001-unified-express-ssr-runtime-and-safe-hast-pipeline.md) | 统一 Express 5 SSR 入口、互斥站点缓存与 SafeHast 安全渲染管线 | `Accepted` | `2027-01-01` |
| [ADR-0002](./0002-seo-zero-reflection-proxy-interactions-and-dual-news-routing.md) | 零反射 SEO 收敛矩阵、代理直连交互流与新闻/公告双类型路由探测 | `Accepted` | `2027-01-01` |
