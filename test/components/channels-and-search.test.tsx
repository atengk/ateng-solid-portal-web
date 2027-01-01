// @vitest-environment happy-dom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRoutesStub, Outlet } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PortalBootstrapVO, PortalEntryDetailVO } from '~/api/types';
import { PortalShell } from '~/components/PortalShell';
import { getBuiltinPortalMessages } from '~/lib/i18n';
import type { CompiledMarkdownResult } from '~/lib/safe-hast';
import type { PortalLayoutLoaderData } from '~/routes/portal-layout';
import ProductsListRoute, { type ProductsListLoaderData } from '~/routes/products';
import ProductDetailRoute, { type ProductDetailLoaderData } from '~/routes/products-detail';
import SearchRoute, { type SearchRouteLoaderData } from '~/routes/search';

/**
 * 接缝二（5 大内容频道与搜索页浏览器交互测试，基于 createRoutesStub + happy-dom）：
 * 1. 验证搜索页纯 React 关键词高亮对 `<script>` 与正则元字符零脚本注入；
 * 2. 验证空态筛选一键重置按钮生效并指向无筛选基准路径；
 * 3. 验证产品详情「咨询此方案」携带 `?product=:slug` 跳至当前作用域留资页，
 *    且关联公开资料下载触发同源代理签链并即时局部刷新下载计数。
 *
 * @author Ateng
 * @since 2027-01-01
 */

function makeBootstrap(): PortalBootstrapVO {
  return {
    siteId: '5001',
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
    contactEmail: null,
    contactPhone: null,
    contactAddress: null,
    copyrightText: null,
    footerSummary: null,
    socialLinks: [],
    headerNavs: [],
    footerNavs: [],
    leadEnabled: true,
    leadCaptchaEnabled: true,
    siteVersion: 1,
    previewMode: false,
  };
}

function makeLayoutData(
  scope: { siteCode: string | null; locale: string | null } = { siteCode: null, locale: null },
): PortalLayoutLoaderData {
  return {
    scope,
    siteHostKey: scope.siteCode ? `site:${scope.siteCode}` : 'host:www.acme.example.com',
    bootstrap: makeBootstrap(),
    messages: getBuiltinPortalMessages('zh-CN'),
    previewMode: false,
    canonicalOrigin: 'https://www.acme.example.com',
  };
}

const EMPTY_COMPILED_MD: CompiledMarkdownResult = {
  ast: {
    type: 'root',
    children: [
      {
        type: 'element',
        tagName: 'p',
        children: [{ type: 'text', value: '安全预编译正文内容。' }],
      },
    ],
  },
  toc: [],
  truncated: false,
  contentHash: 'hash-demo',
};

describe('频道交互：关键词安全高亮、空态重置、产品询盘预填与下载计数刷新（接缝二）', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('搜索页纯 React 关键词高亮对恶意 HTML 与正则元字符零脚本注入，无结果时一键重置筛选生效', async () => {
    const layoutData = makeLayoutData({ siteCode: null, locale: null });
    const maliciousQuery = '<script>alert(1)</script> (test)+';
    const searchData: SearchRouteLoaderData = {
      keyword: maliciousQuery,
      activeType: 'ALL',
      page: {
        records: [
          {
            id: 'hit-1',
            entryType: 'PRODUCT',
            categoryId: '1',
            categoryName: '安全底座',
            slug: 'safe-portal',
            localeCode: 'zh-CN',
            title: '安全防注入测试 <script>alert(1)</script>',
            snippet: '匹配原文片段：<script>alert(1)</script> 与 (test)+ 均以纯文本呈现。',
            coverUrl: null,
            publishTime: '2027-01-01 08:00:00',
          },
        ],
        total: 1,
        size: 12,
        current: 1,
        pages: 1,
      },
    };

    const Stub = createRoutesStub([
      {
        id: 'scope-root',
        path: '/',
        loader: () => layoutData,
        Component() {
          return (
            <PortalShell
              bootstrap={layoutData.bootstrap}
              scope={layoutData.scope}
              messages={layoutData.messages}
            >
              <Outlet />
            </PortalShell>
          );
        },
        children: [
          {
            path: 'search',
            loader: () => searchData,
            Component: SearchRoute as never,
          },
        ],
      },
    ]);

    const { container, unmount } = render(<Stub initialEntries={['/search?q=xss']} />);

    await waitFor(() => {
      const snippet = container.querySelector('[data-portal-search-snippet="hit-1"]');
      expect(snippet).not.toBeNull();
      // 严禁出现真实 <script> DOM 节点，但命中词以纯文本 <mark> 高亮展示
      expect(container.querySelector('script')).toBeNull();
      const marks = Array.from(snippet?.querySelectorAll('mark') ?? []);
      expect(marks.some((m) => m.textContent === '<script>alert(1)</script>')).toBe(true);
      expect(marks.some((m) => m.textContent === '(test)+')).toBe(true);
    });

    unmount();

    // 空态筛选一键重置按钮验证
    const emptyProductsData: ProductsListLoaderData = {
      page: { records: [], total: 0, size: 12, current: 1, pages: 0 },
      categories: [{ code: 'core', name: '平台核心' }],
      activeCategory: 'core',
      keyword: '不存在',
    };

    const EmptyStub = createRoutesStub([
      {
        id: 'scope-root',
        path: '/',
        loader: () => layoutData,
        Component() {
          return (
            <PortalShell
              bootstrap={layoutData.bootstrap}
              scope={layoutData.scope}
              messages={layoutData.messages}
            >
              <Outlet />
            </PortalShell>
          );
        },
        children: [
          {
            path: 'products',
            loader: () => emptyProductsData,
            Component: ProductsListRoute as never,
          },
        ],
      },
    ]);

    render(<EmptyStub initialEntries={['/products?category=core&q=不存在']} />);

    await waitFor(() => {
      const resetLink = screen.getByRole('link', { name: '重置筛选条件' });
      expect(resetLink).toHaveAttribute('href', '/products');
    });
  });

  it('产品详情「咨询此方案」携带 ?product=:slug 跳转留资页，且关联资料下载调用同源代理并即时刷新下载计数', async () => {
    const layoutData = makeLayoutData({ siteCode: 'acme', locale: null });
    const entry: PortalEntryDetailVO = {
      id: '300',
      entryType: 'PRODUCT',
      categoryId: '1',
      categoryCode: 'core',
      categoryName: '平台核心',
      slug: 'enterprise-iam',
      localeCode: 'zh-CN',
      status: 'PUBLISHED',
      title: '统一认证与权限内核',
      summary: '开箱即用多租户权限基座',
      contentMd: '正文',
      coverUrl: null,
      isPinned: 0,
      isFeatured: 1,
      sort: 1,
      viewCount: 10,
      publishTime: '2027-01-01 08:00:00',
      updateTime: '2027-01-01 08:00:00',
      seoTitle: null,
      seoDescription: null,
      seoKeywords: null,
      extra: null,
      extraI18n: { specs: [{ key: '运行时', value: 'Java 21' }] },
      relatedProducts: [],
      relatedCases: [],
      relatedDownloads: [
        {
          id: 'dl-99',
          title: '产品白皮书 PDF',
          summary: '详细技术架构',
          coverUrl: null,
          fileName: 'iam-guide.pdf',
          fileExt: 'pdf',
          fileSize: 1_048_576,
          versionLabel: 'v2.0',
          downloadCount: 15,
        },
      ],
      prevEntry: null,
      nextEntry: null,
      previewMode: false,
    };

    const detailData: ProductDetailLoaderData = {
      entry,
      compiled: EMPTY_COMPILED_MD,
    };

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 200,
          msg: 'ok',
          data: {
            id: 'dl-99',
            url: '/storage/local/download?token=signed_ok',
            fileName: 'iam-guide.pdf',
            fileExt: 'pdf',
            fileSize: 1_048_576,
            downloadCount: 16,
            presigned: false,
            expiresInSeconds: 300,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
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
            <PortalShell
              bootstrap={layoutData.bootstrap}
              scope={layoutData.scope}
              messages={layoutData.messages}
            >
              <Outlet />
            </PortalShell>
          );
        },
        children: [
          {
            path: 'products/:slug',
            loader: () => detailData,
            Component: ProductDetailRoute as never,
          },
        ],
      },
    ]);

    render(<Stub initialEntries={['/s/acme/products/enterprise-iam']} />);

    await waitFor(() => {
      const consultLink = screen.getByRole('link', { name: '咨询此方案' });
      expect(consultLink).toHaveAttribute(
        'href',
        '/s/acme/contact?product=enterprise-iam&type=DEMO',
      );
      expect(screen.getByText('Java 21')).toBeInTheDocument();
      expect(screen.getByText(/15 次下载/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: '立即下载' }));

    await waitFor(() => {
      expect(screen.getByText(/16 次下载/)).toBeInTheDocument();
      expect(clickSpy).toHaveBeenCalledTimes(1);
    });

    // 确认在 /s/acme 作用域下注入了互斥 X-Portal-Site-Code
    const headers = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
    expect(headers.get('x-portal-site-code')).toBe('acme');
    expect(headers.get('x-portal-host')).toBeNull();
  });
});
