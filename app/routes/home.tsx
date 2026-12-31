import { Globe, Layers, Palette, ShieldCheck } from 'lucide-react';
import { useMatches } from 'react-router';
import { SafeMarkdownView } from '~/components/SafeMarkdownView';
import { BRAND_CONFIG } from '~/config/brand';
import { getBuiltinPortalMessages, translatePortal } from '~/lib/i18n';
import { compileMarkdownToSafeHast } from '~/lib/markdown.server';
import { normalizePortalColorMode } from '~/lib/theme';
import type { Route } from './+types/home';
import type { PortalLayoutLoaderData } from './portal-layout';

/**
 * 门户底盘首页联调验证视图：
 * 汇合 portal-layout 实时 /portal/bootstrap 多租户站点引导数据与服务端 Safe Content Pipeline
 * 编译结果，直观呈现当前运行态品牌、多语种导航状态与 <SafeMarkdownView> 安全高亮联调块。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const VERIFICATION_MARKDOWN_ZH = [
  '## 安全内容管线联调验证',
  '本区块由服务端 `compileMarkdownToSafeHast()` 预编译为精简 `SafeHastRoot` 并在浏览器端由 `<SafeMarkdownView>` 纯 `React.createElement` 递归渲染，全仓零裸 HTML 注入、零客户端 Shiki WASM 下载。',
  '### 多租户 SSR 底盘基线',
  '| 能力项 | 运行态约束 | 状态 |\n| :--- | :--- | :---: |\n| Site Host Key | `host:` 与 `site:` 严格互斥 | 已就绪 |\n| 三维双模缓存 | LRU + Single-Flight + ETag 304 | 已就绪 |\n| 主题防闪烁 | 零 SSR Cookie + `cspNonce` 首绘同步 | 已就绪 |',
  '### Shiki CSS Variables 双主题高亮',
  '```ts\nimport { compileMarkdownToSafeHast } from "~/lib/markdown.server";\n\nexport async function loadArticle(markdown: string) {\n  return compileMarkdownToSafeHast(markdown);\n}\n```',
  '```bash\npnpm run typecheck && pnpm run lint && pnpm run build\n```',
  '参考架构规格：[React Router 文档](https://reactrouter.com/) · [站内根入口](/)',
].join('\n\n');

const VERIFICATION_MARKDOWN_EN = [
  '## Safe Content Pipeline Verification',
  'Compiled exclusively on the server into a lean `SafeHastRoot` and rendered via pure `React.createElement` in `<SafeMarkdownView>` with zero raw HTML injection and zero client-side Shiki WASM payload.',
  '### Multi-Tenant SSR Chassis Baseline',
  '| Capability | Runtime Invariant | Status |\n| :--- | :--- | :---: |\n| Site Host Key | Mutual exclusion between `host:` and `site:` | Ready |\n| 3D Dual-Mode Cache | LRU + Single-Flight + ETag 304 | Ready |\n| Anti-FOUC Theme | Zero SSR Cookie + `cspNonce` pre-paint sync | Ready |',
  '### Shiki CSS Variables Dual-Theme Highlighting',
  '```ts\nimport { compileMarkdownToSafeHast } from "~/lib/markdown.server";\n\nexport async function loadArticle(markdown: string) {\n  return compileMarkdownToSafeHast(markdown);\n}\n```',
  '```bash\npnpm run typecheck && pnpm run lint && pnpm run build\n```',
  'Reference: [React Router Docs](https://reactrouter.com/) · [Portal Home](/)',
].join('\n\n');

export function meta({ matches }: Route.MetaArgs) {
  let siteTitle = BRAND_CONFIG.siteTitle;
  let description = BRAND_CONFIG.metaDescription;

  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const candidate = matches[index]?.loaderData as Partial<PortalLayoutLoaderData> | undefined;
    if (candidate?.bootstrap) {
      const name = candidate.bootstrap.siteName?.trim() || BRAND_CONFIG.shortName;
      const suffix = candidate.bootstrap.seoTitleSuffix?.trim();
      siteTitle = suffix ? `${name} - ${suffix}` : name;
      description =
        candidate.bootstrap.seoDescription?.trim() ||
        candidate.bootstrap.siteTagline?.trim() ||
        BRAND_CONFIG.metaDescription;
      break;
    }
  }

  return [
    { title: siteTitle },
    { name: 'description', content: description },
  ];
}

export async function loader({ params }: Route.LoaderArgs) {
  const isEnglish = params.locale?.toLowerCase().startsWith('en') ?? false;
  const sampleDoc = await compileMarkdownToSafeHast(
    isEnglish ? VERIFICATION_MARKDOWN_EN : VERIFICATION_MARKDOWN_ZH,
  );
  return { sampleDoc };
}

function usePortalLayoutData(): PortalLayoutLoaderData | undefined {
  const matches = useMatches();
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const candidate = matches[index]?.loaderData as Partial<PortalLayoutLoaderData> | undefined;
    if (candidate?.bootstrap && candidate?.scope) {
      return candidate as PortalLayoutLoaderData;
    }
  }
  return undefined;
}

export default function HomeRoute({ loaderData }: Route.ComponentProps) {
  const layoutData = usePortalLayoutData();
  const bootstrap = layoutData?.bootstrap;
  const messages = layoutData?.messages ?? getBuiltinPortalMessages(bootstrap?.currentLocale);

  const brandName = bootstrap?.siteName?.trim() || BRAND_CONFIG.shortName;
  const tagline =
    bootstrap?.siteTagline?.trim() || bootstrap?.slogan?.trim() || BRAND_CONFIG.metaDescription;
  const colorMode = normalizePortalColorMode(bootstrap?.defaultColorMode);
  const primaryHex = bootstrap?.themePrimaryColor?.trim() || BRAND_CONFIG.primaryColorLight;
  const copyLabel = translatePortal(messages, 'portal.code.copy', '复制代码');
  const copiedLabel = translatePortal(messages, 'portal.code.copied', '已复制');
  const copyFailedLabel = translatePortal(messages, 'portal.code.copyFailed', '复制失败');

  const sampleDoc = loaderData.sampleDoc;

  return (
    <div className="space-y-10">
      {/* 1. 运行态站点品牌与 SSR 引导概览 */}
      <section className="rounded-xl border border-portal-border bg-portal-surface p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center rounded-full border border-portal-primary-border bg-portal-primary-soft px-2.5 py-0.5 font-mono font-medium text-portal-primary">
            {bootstrap?.siteCode ?? 'default'}
          </span>
          <span className="inline-flex items-center rounded-full border border-portal-border bg-portal-canvas px-2.5 py-0.5 font-mono text-portal-text-secondary">
            {bootstrap?.currentLocale ?? 'zh-CN'}
          </span>
          {layoutData?.siteHostKey ? (
            <span className="inline-flex items-center rounded-full border border-portal-border bg-portal-canvas px-2.5 py-0.5 font-mono text-portal-text-muted">
              {layoutData.siteHostKey}
            </span>
          ) : null}
        </div>

        <h1 className="mt-4 text-3xl font-semibold tracking-tight text-portal-text-primary sm:text-4xl">
          {brandName}
        </h1>
        <p className="mt-3 max-w-3xl text-base leading-7 text-portal-text-secondary">{tagline}</p>

        {/* 运行态关键参数卡片矩阵 */}
        <dl className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-portal-border-light bg-portal-canvas p-4">
            <dt className="flex items-center gap-2 text-xs font-medium text-portal-text-muted">
              <Palette aria-hidden="true" className="h-3.5 w-3.5 text-portal-primary" />
              <span>动态主色与色彩模式</span>
            </dt>
            <dd className="mt-2 flex items-center gap-2 font-mono text-sm font-semibold text-portal-text-primary">
              <span
                aria-hidden="true"
                className="inline-block h-3.5 w-3.5 rounded-full border border-portal-border bg-portal-primary"
              />
              <span>{primaryHex}</span>
              <span className="text-xs font-normal text-portal-text-muted">({colorMode})</span>
            </dd>
          </div>

          <div className="rounded-lg border border-portal-border-light bg-portal-canvas p-4">
            <dt className="flex items-center gap-2 text-xs font-medium text-portal-text-muted">
              <Globe aria-hidden="true" className="h-3.5 w-3.5 text-portal-primary" />
              <span>启用语种</span>
            </dt>
            <dd className="mt-2 truncate font-mono text-sm font-semibold text-portal-text-primary">
              {(bootstrap?.enabledLocales ?? ['zh-CN']).join(' / ')}
            </dd>
          </div>

          <div className="rounded-lg border border-portal-border-light bg-portal-canvas p-4">
            <dt className="flex items-center gap-2 text-xs font-medium text-portal-text-muted">
              <Layers aria-hidden="true" className="h-3.5 w-3.5 text-portal-primary" />
              <span>页头导航项</span>
            </dt>
            <dd className="mt-2 font-mono text-sm font-semibold text-portal-text-primary">
              {bootstrap?.headerNavs.length ?? 0} 项
            </dd>
          </div>

          <div className="rounded-lg border border-portal-border-light bg-portal-canvas p-4">
            <dt className="flex items-center gap-2 text-xs font-medium text-portal-text-muted">
              <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5 text-portal-primary" />
              <span>安全渲染管线</span>
            </dt>
            <dd className="mt-2 font-mono text-sm font-semibold text-portal-text-primary">
              SafeHast · {sampleDoc.toc.length} 节目录
            </dd>
          </div>
        </dl>
      </section>

      {/* 2. Safe Content Pipeline 服务端编译 + 客户端安全渲染联调区 */}
      <section className="grid gap-8 lg:grid-cols-12">
        <article className="min-w-0 rounded-xl border border-portal-border bg-portal-surface p-6 sm:p-8 lg:col-span-9">
          <SafeMarkdownView
            ast={sampleDoc.ast}
            copyLabel={copyLabel}
            copiedLabel={copiedLabel}
            copyFailedLabel={copyFailedLabel}
          />
        </article>

        {sampleDoc.toc.length > 0 ? (
          <aside className="min-w-0 lg:col-span-3">
            <div className="sticky top-24 rounded-xl border border-portal-border bg-portal-surface p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-portal-text-muted">
                目录大纲
              </p>
              <nav aria-label="文档目录" className="mt-3 space-y-2">
                {sampleDoc.toc.map((item) => (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    className={`block truncate text-xs text-portal-text-secondary transition-colors hover:text-portal-primary ${
                      item.depth === 3 ? 'pl-3' : item.depth === 4 ? 'pl-6' : ''
                    }`}
                  >
                    {item.text}
                  </a>
                ))}
              </nav>
            </div>
          </aside>
        ) : null}
      </section>
    </div>
  );
}
