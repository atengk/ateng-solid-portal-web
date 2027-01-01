// @vitest-environment happy-dom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { domAnimation, LazyMotion, MotionConfig } from 'motion/react';
import { createRoutesStub, Outlet } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PortalBootstrapVO, PortalEntryDetailVO, PortalHomeVO } from '~/api/types';
import { PortalShell } from '~/components/PortalShell';
import { getBuiltinPortalMessages } from '~/lib/i18n';
import type { CompiledMarkdownResult } from '~/lib/safe-hast';
import ContactRoute, { type ContactLoaderData } from '~/routes/contact';
import HomeRoute, { type HomeRouteLoaderData } from '~/routes/home';
import NewsDetailRoute, { type NewsDetailLoaderData } from '~/routes/news-detail';
import type { PortalLayoutLoaderData } from '~/routes/portal-layout';
import ProductDetailRoute, { type ProductDetailLoaderData } from '~/routes/products-detail';
import SearchRoute, { type SearchRouteLoaderData } from '~/routes/search';

/**
 * 接缝二（Spec 14C-T6 跨频道端到端交互闭环测试，基于 createRoutesStub + happy-dom）：
 * 1. 商业转化闭环：/s/acme 首页 products_showcase 橱窗 -> 产品详情 -> 关联公开资料代理下载计数刷新
 *    -> 「咨询此方案」携带 ?product=iam-kernel&type=DEMO 跳转 /s/acme/contact 自动预填并按需懒拉验证码；
 * 2. 检索导航闭环：/en-US 顶栏搜索入口 -> /en-US/search 纯 React 安全高亮命中结果
 *    -> 点击企业公告命中卡跳转 /en-US/news/v16-notice 并保持多语种路由作用域；
 * 3. 全程外包 MotionConfig(reducedMotion="user") + LazyMotion(domAnimation, strict)，验证无全量 motion 误用。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const SAMPLE_CAPTCHA_URI = 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=';

const SAMPLE_COMPILED_MD: CompiledMarkdownResult = {
  ast: {
    type: 'root',
    children: [
      {
        type: 'element',
        tagName: 'p',
        children: [{ type: 'text', value: '经 Safe Content Pipeline 预编译的安全正文。' }],
      },
    ],
  },
  toc: [],
  truncated: false,
  contentHash: 'hash-cross-channel',
};

function makeBootstrap(overrides: Partial<PortalBootstrapVO> = {}): PortalBootstrapVO {
  return {
    siteId: '7001',
    siteCode: 'acme',
    primaryDomain: 'www.acme.example.com',
    defaultLocale: 'zh-CN',
    currentLocale: 'zh-CN',
    enabledLocales: ['zh-CN', 'en-US'],
    siteName: '云升智造',
    siteTagline: '企业级数字门户',
    slogan: null,
    seoTitleSuffix: '云升智造',
    seoDescription: null,
    seoKeywords: null,
    themePrimaryColor: '#0F766E',
    defaultColorMode: 'light',
    logoUrl: null,
    darkLogoUrl: null,
    faviconUrl: null,
    icpNumber: null,
    icpUrl: null,
    policeNumber: null,
    policeUrl: null,
    contactEmail: 'sales@acme.example.com',
    contactPhone: '400-800-7001',
    contactAddress: null,
    copyrightText: '© 2027 云升智造',
    footerSummary: null,
    socialLinks: [],
    headerNavs: [],
    footerNavs: [],
    leadEnabled: true,
    leadCaptchaEnabled: true,
    siteVersion: 1,
    previewMode: false,
    ...overrides,
  };
}

function makeLayoutData(
  scope: { siteCode: string | null; locale: string | null },
  bootstrapOverrides: Partial<PortalBootstrapVO> = {},
): PortalLayoutLoaderData {
  const locale = scope.locale ?? bootstrapOverrides.currentLocale ?? 'zh-CN';
  return {
    scope,
    siteHostKey: scope.siteCode ? `site:${scope.siteCode}` : 'host:www.acme.example.com',
    bootstrap: makeBootstrap({ currentLocale: locale, ...bootstrapOverrides }),
    messages: getBuiltinPortalMessages(locale),
    previewMode: false,
    canonicalOrigin: 'https://www.acme.example.com',
  };
}

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('跨频道全链路交互闭环（接缝二 · LazyMotion strict）', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('首页橱窗 -> 产品详情 -> 关联资料下载计数刷新 -> 「咨询此方案」预填留资并按需懒拉验证码', async () => {
    const layoutData = makeLayoutData({ siteCode: 'acme', locale: null });

    const homeData: HomeRouteLoaderData = {
      home: {
        siteId: '7001',
        siteCode: 'acme',
        currentLocale: 'zh-CN',
        siteVersion: 1,
        previewMode: false,
        blocks: [
          {
            id: 'blk-products',
            blockType: 'products_showcase',
            blockCode: 'home_products',
            status: 'PUBLISHED',
            sort: 1,
            localeCode: 'zh-CN',
            title: '核心产品矩阵',
            subtitle: '按需组合企业级安全与应用能力',
            config: { mode: 'AUTO', limit: 3 },
            content: {},
            embeddedItems: [
              {
                id: 'prod-1',
                entryType: 'PRODUCT',
                categoryId: 'cat-1',
                categoryCode: 'iam',
                categoryName: '身份与权限',
                slug: 'iam-kernel',
                localeCode: 'zh-CN',
                title: '统一认证权限内核',
                summary: '开箱即用的多租户 RBAC 与单点登录安全基座。',
                coverUrl: null,
                isPinned: 0,
                isFeatured: 1,
                sort: 1,
                viewCount: 88,
                publishTime: '2027-01-01 08:00:00',
                updateTime: '2027-01-01 08:00:00',
                extra: null,
                extraI18n: null,
              },
            ],
          },
        ],
      } satisfies PortalHomeVO,
    };

    const productDetailData: ProductDetailLoaderData = {
      entry: {
        id: 'prod-1',
        entryType: 'PRODUCT',
        categoryId: 'cat-1',
        categoryCode: 'iam',
        categoryName: '身份与权限',
        slug: 'iam-kernel',
        localeCode: 'zh-CN',
        status: 'PUBLISHED',
        title: '统一认证权限内核',
        summary: '开箱即用的多租户 RBAC 与单点登录安全基座。',
        contentMd: '安全架构正文',
        coverUrl: null,
        isPinned: 0,
        isFeatured: 1,
        sort: 1,
        viewCount: 88,
        publishTime: '2027-01-01 08:00:00',
        updateTime: '2027-01-01 08:00:00',
        seoTitle: null,
        seoDescription: null,
        seoKeywords: null,
        extra: null,
        extraI18n: {
          specs: [{ label: '认证协议', value: 'OAuth 2.0 / OIDC / SAML' }],
        },
        relatedProducts: [],
        relatedCases: [],
        relatedDownloads: [
          {
            id: 'dl-901',
            title: 'IAM 架构白皮书 2027',
            summary: '涵盖多租户隔离与零信任网关架构选型。',
            coverUrl: null,
            fileName: 'iam-whitepaper-2027.pdf',
            fileExt: 'pdf',
            fileSize: 2048000,
            versionLabel: 'v2.0',
            downloadCount: 12,
          },
        ],
        prevEntry: null,
        nextEntry: null,
        previewMode: false,
      } satisfies PortalEntryDetailVO,
      compiled: SAMPLE_COMPILED_MD,
    };

    const fetchMock = vi.spyOn(globalThis, 'fetch');
    // 1. 产品页关联资料下载签链响应
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse({
        code: 200,
        msg: 'ok',
        data: {
          id: 'dl-901',
          fileName: 'iam-whitepaper-2027.pdf',
          url: '/storage/local/download?token=signed-demo',
          downloadCount: 13,
        },
      }),
    );
    // 2. 跳转留资页后的客户端懒拉图形验证码响应
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse({
        code: 200,
        msg: 'ok',
        data: {
          captchaKey: 'ck-journey-1',
          imageBase64: SAMPLE_CAPTCHA_URI,
          expireSeconds: 120,
        },
      }),
    );

    // 拦截同页隐藏 <a download> 点击防止 happy-dom 导航告警
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    const Stub = createRoutesStub([
      {
        id: 'scope-site',
        path: '/s/:siteCode',
        loader: () => layoutData,
        Component() {
          return (
            <MotionConfig reducedMotion="user">
              <LazyMotion features={domAnimation} strict>
                <PortalShell
                  bootstrap={layoutData.bootstrap}
                  scope={layoutData.scope}
                  messages={layoutData.messages}
                >
                  <Outlet />
                </PortalShell>
              </LazyMotion>
            </MotionConfig>
          );
        },
        children: [
          {
            index: true,
            loader: () => homeData,
            Component: HomeRoute as never,
          },
          {
            path: 'products/:slug',
            loader: () => productDetailData,
            Component: ProductDetailRoute as never,
          },
          {
            path: 'contact',
            loader: ({ request }): ContactLoaderData => {
              const sp = new URL(request.url).searchParams;
              return {
                products: [{ slug: 'iam-kernel', title: '统一认证权限内核' }],
                prefillLeadType: sp.get('type') === 'DEMO' ? 'DEMO' : 'OTHER',
                prefillProductSlug: sp.get('product') ?? '',
                utmSource: sp.get('utm_source') ?? '',
                utmMedium: sp.get('utm_medium') ?? '',
                utmCampaign: sp.get('utm_campaign') ?? '',
              };
            },
            Component: ContactRoute as never,
          },
        ],
      },
    ]);

    const { container, unmount } = render(<Stub initialEntries={['/s/acme']} />);

    // 1. 首页橱窗展示产品卡，且尚未触发 /portal/captcha 请求
    const productLink = await screen.findByRole('link', { name: /统一认证权限内核/ });
    expect(productLink.getAttribute('href')).toBe('/s/acme/products/iam-kernel');
    expect(fetchMock).not.toHaveBeenCalled();

    // 2. 点击产品卡进入产品详情页
    fireEvent.click(productLink);
    await waitFor(() => {
      expect(container.querySelector('[data-portal-detail="product"]')).not.toBeNull();
    });
    expect(screen.getByText('OAuth 2.0 / OIDC / SAML')).toBeTruthy();

    // 3. 在产品详情页触发关联资料下载，验证 X-Portal-Site-Code 与即时计数刷新
    const downloadCard = container.querySelector('[data-portal-download-card="dl-901"]');
    const downloadBtn = downloadCard?.querySelector('button');
    expect(downloadBtn).not.toBeNull();
    fireEvent.click(downloadBtn as HTMLButtonElement);

    await waitFor(() => {
      const countEl = container.querySelector('[data-portal-download-count="dl-901"]');
      expect(countEl?.textContent).toContain('13');
    });
    expect(clickSpy).toHaveBeenCalledTimes(1);
    const [dlUrl, dlInit] = fetchMock.mock.calls[0] ?? [];
    expect(String(dlUrl)).toBe('/portal/downloads/dl-901/url');
    expect(new Headers(dlInit?.headers).get('X-Portal-Site-Code')).toBe('acme');

    // 4. 点击「咨询此方案」跳转 /s/acme/contact?product=iam-kernel&type=DEMO 并验证预填与懒拉验证码
    const consultLink = container.querySelector('[data-portal-product-consult="true"]');
    expect(consultLink).not.toBeNull();
    expect(consultLink?.getAttribute('href')).toBe('/s/acme/contact?product=iam-kernel&type=DEMO');
    fireEvent.click(consultLink as HTMLElement);

    await waitFor(() => {
      expect(container.querySelector('[data-portal-lead-form="true"]')).not.toBeNull();
    });
    const leadTypeTrigger = container.querySelector('#lead-type');
    const leadProductTrigger = container.querySelector('#lead-product');
    expect(leadTypeTrigger?.textContent).toContain('预约产品演示');
    expect(leadProductTrigger?.textContent).toContain('统一认证权限内核');

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const captchaImg = container.querySelector(
        '[data-portal-captcha-img="true"]',
      ) as HTMLImageElement | null;
      expect(captchaImg?.getAttribute('src')).toBe(SAMPLE_CAPTCHA_URI);
    });
    const [captchaUrl, captchaInit] = fetchMock.mock.calls[1] ?? [];
    expect(String(captchaUrl)).toBe('/portal/captcha');
    expect(new Headers(captchaInit?.headers).get('X-Portal-Site-Code')).toBe('acme');

    unmount();
  });

  it('多语种 /en-US 顶栏搜索入口 -> /en-US/search 安全高亮 -> 点击命中公告跳转 /en-US/news/:slug 保持作用域', async () => {
    const layoutData = makeLayoutData({ siteCode: null, locale: 'en-US' });

    const homeData: HomeRouteLoaderData = {
      home: {
        siteId: '7001',
        siteCode: 'acme',
        currentLocale: 'en-US',
        siteVersion: 1,
        previewMode: false,
        blocks: [],
      },
    };

    const searchData: SearchRouteLoaderData = {
      keyword: 'v1.6',
      activeType: 'ALL',
      page: {
        records: [
          {
            id: 'notice-16',
            entryType: 'NOTICE',
            categoryId: 'cat-notice',
            categoryName: 'Announcements',
            slug: 'v16-notice',
            localeCode: 'en-US',
            title: 'Platform v1.6 Maintenance Notice',
            snippet: 'Scheduled upgrade for v1.6 portal release without downtime.',
            coverUrl: null,
            publishTime: '2027-01-01 09:00:00',
          },
        ],
        total: 1,
        size: 12,
        current: 1,
        pages: 1,
      },
    };

    const noticeDetailData: NewsDetailLoaderData = {
      entry: {
        id: 'notice-16',
        entryType: 'NOTICE',
        categoryId: 'cat-notice',
        categoryCode: 'announcements',
        categoryName: 'Announcements',
        slug: 'v16-notice',
        localeCode: 'en-US',
        status: 'PUBLISHED',
        title: 'Platform v1.6 Maintenance Notice',
        summary: 'Zero-downtime rolling upgrade window.',
        contentMd: 'Upgrade notes',
        coverUrl: null,
        isPinned: 1,
        isFeatured: 0,
        sort: 1,
        viewCount: 42,
        publishTime: '2027-01-01 09:00:00',
        updateTime: '2027-01-01 09:00:00',
        seoTitle: null,
        seoDescription: null,
        seoKeywords: null,
        extra: null,
        extraI18n: { author: 'Ops Team', tags: ['release'] },
        relatedProducts: [],
        relatedCases: [],
        relatedDownloads: [],
        prevEntry: null,
        nextEntry: null,
        previewMode: false,
      },
      compiled: SAMPLE_COMPILED_MD,
    };

    const Stub = createRoutesStub([
      {
        id: 'scope-locale',
        path: '/:locale',
        loader: () => layoutData,
        Component() {
          return (
            <MotionConfig reducedMotion="user">
              <LazyMotion features={domAnimation} strict>
                <PortalShell
                  bootstrap={layoutData.bootstrap}
                  scope={layoutData.scope}
                  messages={layoutData.messages}
                >
                  <Outlet />
                </PortalShell>
              </LazyMotion>
            </MotionConfig>
          );
        },
        children: [
          {
            index: true,
            loader: () => homeData,
            Component: HomeRoute as never,
          },
          {
            path: 'search',
            loader: () => searchData,
            Component: SearchRoute as never,
          },
          {
            path: 'news/:slug',
            loader: () => noticeDetailData,
            Component: NewsDetailRoute as never,
          },
        ],
      },
    ]);

    const { container, unmount } = render(<Stub initialEntries={['/en-US']} />);

    // 1. 点击顶栏站内搜索图标进入 /en-US/search（等待 RoutesStub loader 完成首屏挂载）
    await waitFor(() => {
      expect(container.querySelector('[data-portal-header-search="true"]')).not.toBeNull();
    });
    const headerSearchLink = container.querySelector('[data-portal-header-search="true"]');
    expect(headerSearchLink?.getAttribute('href')).toBe('/en-US/search');
    fireEvent.click(headerSearchLink as HTMLElement);

    await waitFor(() => {
      expect(container.querySelector('[data-portal-channel="search"]')).not.toBeNull();
    });

    // 2. 验证纯 React 高亮无 script 注入，且命中公告链接保持 /en-US 作用域
    const snippetEl = container.querySelector('[data-portal-search-snippet="notice-16"]');
    expect(snippetEl?.querySelector('mark')?.textContent).toBe('v1.6');
    expect(container.querySelector('script')).toBeNull();

    const hitCard = container.querySelector('[data-portal-search-hit="notice-16"]');
    const hitLink = hitCard?.querySelector('h2 a');
    expect(hitLink?.getAttribute('href')).toBe('/en-US/news/v16-notice');

    // 3. 点击命中卡片进入 /en-US/news/v16-notice 企业公告详情页
    fireEvent.click(hitLink as HTMLElement);
    await waitFor(() => {
      const detailEl = container.querySelector('[data-portal-detail="news"]');
      expect(detailEl).not.toBeNull();
      expect(detailEl?.getAttribute('data-portal-entry-type')).toBe('NOTICE');
    });

    // 顶栏搜索入口依旧锚定 /en-US 作用域
    expect(
      container.querySelector('[data-portal-header-search="true"]')?.getAttribute('href'),
    ).toBe('/en-US/search');

    unmount();
  });
});
