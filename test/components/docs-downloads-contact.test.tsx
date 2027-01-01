// @vitest-environment happy-dom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRoutesStub, Outlet } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PortalBootstrapVO } from '~/api/types';
import { PortalShell } from '~/components/PortalShell';
import { getBuiltinPortalMessages } from '~/lib/i18n';
import type { CompiledMarkdownResult } from '~/lib/safe-hast';
import ContactRoute, { type ContactLoaderData } from '~/routes/contact';
import DocsDetailRoute, { type DocsDetailLoaderData } from '~/routes/docs-detail';
import DownloadsListRoute, { type DownloadsListLoaderData } from '~/routes/downloads';
import type { PortalLayoutLoaderData } from '~/routes/portal-layout';

/**
 * 接缝二（/contact 留资全分支、/downloads 下载计数刷新、/docs/:slug 移动抽屉浏览器交互测试）：
 * 1. /contact：URL 参数预填、仅填邮箱与仅填国际 E.164 手机号校验通过、双空阻断并聚焦错项、蜜罐字段隐藏、
 *    客户端懒拉验证码与点击刷新（不重复拼接 Data URI）、131012 自动换图、双形态 429 Retry-After 倒计时、
 *    40003 防重、131013 关闭态以及提交成功雪花流水号回执；
 * 2. /downloads：点击下载经同源代理签链触发同页安全下载并即时局部刷新 downloadCount；
 * 3. /docs/:slug：移动端 Base UI 目录抽屉开合、未分类 general 节点与 TOC 锚点渲染验证。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const SAMPLE_CAPTCHA_URI = 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=';
const SAMPLE_CAPTCHA_URI_2 = 'data:image/svg+xml;base64,PHN2ZyBpZD0iMiI+PC9zdmc+';

function makeBootstrap(overrides: Partial<PortalBootstrapVO> = {}): PortalBootstrapVO {
  return {
    siteId: '6001',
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
    contactPhone: '400-800-6001',
    contactAddress: '杭州市西湖区',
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
  overrides: Partial<PortalBootstrapVO> = {},
  scope: { siteCode: string | null; locale: string | null } = { siteCode: 'acme', locale: null },
): PortalLayoutLoaderData {
  return {
    scope,
    siteHostKey: scope.siteCode ? `site:${scope.siteCode}` : 'host:www.acme.example.com',
    bootstrap: makeBootstrap(overrides),
    messages: getBuiltinPortalMessages('zh-CN'),
    previewMode: false,
    canonicalOrigin: 'https://www.acme.example.com',
  };
}

function makeJsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function renderContactStub(
  loaderData: ContactLoaderData,
  layoutData: PortalLayoutLoaderData = makeLayoutData(),
  initialEntry = '/s/acme/contact?product=iam-kernel&type=LICENSE&utm_source=baidu',
) {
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
          path: 'contact',
          loader: () => loaderData,
          Component: ContactRoute as never,
        },
      ],
    },
  ]);

  return render(<Stub initialEntries={[initialEntry]} />);
}

describe('/contact 五层防刷留资全分支交互（接缝二）', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const baseContactLoaderData: ContactLoaderData = {
    products: [{ slug: 'iam-kernel', title: '统一认证权限内核' }],
    prefillLeadType: 'LICENSE',
    prefillProductSlug: 'iam-kernel',
    utmSource: 'baidu',
    utmMedium: 'cpc',
    utmCampaign: 'q1-launch',
  };

  it('URL 参数预填、双空阻断并聚焦错项、客户端懒拉与点击刷新验证码（零重复拼接 Data URI），以及仅填国际手机号提交成功拿回执', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    // 1. 首次挂载懒拉验证码
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse({
        code: 200,
        msg: 'ok',
        data: { captchaKey: 'ck-1', imageBase64: SAMPLE_CAPTCHA_URI, expireSeconds: 120 },
      }),
    );
    // 2. 点击图片刷新验证码
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse({
        code: 200,
        msg: 'ok',
        data: { captchaKey: 'ck-2', imageBase64: SAMPLE_CAPTCHA_URI_2, expireSeconds: 120 },
      }),
    );
    // 3. 提交成功返回雪花流水号
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse({
        code: 200,
        msg: 'ok',
        data: { leadId: '1880000000000000999', createdAt: '2027-01-01 08:45:00' },
      }),
    );

    renderContactStub(baseContactLoaderData);

    // 验证 URL 预填与蜜罐隐藏属性
    await waitFor(
      () => {
        const captchaImg = document.querySelector<HTMLImageElement>('[data-portal-captcha-img="true"]');
        expect(captchaImg?.getAttribute('src')).toBe(SAMPLE_CAPTCHA_URI);
      },
      { timeout: 5_000 },
    );
    expect(screen.getByLabelText('咨询类型')).toHaveTextContent('商业授权与报价');
    expect(screen.getByLabelText('意向产品（可选）')).toHaveTextContent('统一认证权限内核');

    const honeypot = document.querySelector<HTMLInputElement>('[data-portal-honeypot="true"]');
    expect(honeypot).not.toBeNull();
    expect(honeypot?.tabIndex).toBe(-1);

    // 点击验证码图片刷新，确认 src 直接替换且不重复拼接 data:image 前缀
    fireEvent.click(document.querySelector('[data-portal-captcha-img-btn="true"]')!);
    await waitFor(
      () => {
        const captchaImg = document.querySelector<HTMLImageElement>('[data-portal-captcha-img="true"]');
        expect(captchaImg?.getAttribute('src')).toBe(SAMPLE_CAPTCHA_URI_2);
      },
      { timeout: 5_000 },
    );

    // 填写姓名、企业与验证码但手机/邮箱双空 -> 校验阻断并聚焦手机输入框
    fireEvent.input(screen.getByLabelText(/联系人姓名/), { target: { value: '张明' } });
    fireEvent.input(screen.getByLabelText(/企业或组织名称/), { target: { value: '云升智造' } });
    fireEvent.input(screen.getByLabelText(/图形验证码/), { target: { value: 'A7K9' } });
    fireEvent.click(screen.getByRole('button', { name: '提交咨询申请' }));

    await waitFor(() => {
      expect(screen.getByText('请至少填写联系电话或企业邮箱中的一项')).toBeInTheDocument();
      expect(document.activeElement).toBe(screen.getByLabelText('联系电话'));
    });

    // 仅填国际 E.164 手机号即可通过校验并成功提交拿雪花流水号回执
    fireEvent.input(screen.getByLabelText('联系电话'), { target: { value: '+86-13800138000' } });
    fireEvent.click(screen.getByRole('button', { name: '提交咨询申请' }));

    await waitFor(() => {
      expect(document.querySelector('[data-portal-lead-receipt="true"]')).not.toBeNull();
      expect(screen.getByText('1880000000000000999')).toBeInTheDocument();
    });

    // 验证提交载荷包含 UTM 与互斥 X-Portal-Site-Code
    const submitCall = fetchMock.mock.calls[2];
    const submitHeaders = new Headers(submitCall?.[1]?.headers);
    expect(submitHeaders.get('x-portal-site-code')).toBe('acme');
    expect(submitHeaders.get('x-portal-host')).toBeNull();
    const sentBody = JSON.parse(String(submitCall?.[1]?.body ?? '{}')) as Record<string, unknown>;
    expect(sentBody.utmSource).toBe('baidu');
    expect(sentBody.productSlug).toBe('iam-kernel');
    expect(sentBody.captchaKey).toBe('ck-2');
    expect(sentBody.phone).toBe('+86-13800138000');
  });

  it('完整处置 131012 自动换图、双形态 429 Retry-After 倒计时、40003 防重与 131013 关闭态（含仅填邮箱校验通过）', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    // 1. 初始验证码
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse({
        code: 200,
        msg: 'ok',
        data: { captchaKey: 'ck-a', imageBase64: SAMPLE_CAPTCHA_URI, expireSeconds: 120 },
      }),
    );
    // 2. 首次提交返 131012 -> 触发自动刷新验证码
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse({ code: 131012, msg: '图形验证码错误或已过期', data: null }),
    );
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse({
        code: 200,
        msg: 'ok',
        data: { captchaKey: 'ck-b', imageBase64: SAMPLE_CAPTCHA_URI_2, expireSeconds: 120 },
      }),
    );
    // 3. 再次提交返 40003（@Idempotent 10 秒防重）
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse({ code: 40003, msg: '请勿重复提交', data: null }),
    );
    // 4. 再次提交返应用层 HTTP 200 + Result.code=429 + Retry-After: 25
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse(
        { code: 429, msg: '请求频繁', data: null },
        200,
        { 'Retry-After': '25' },
      ),
    );

    const { unmount } = renderContactStub(baseContactLoaderData);

    await waitFor(() => {
      expect(document.querySelector('[data-portal-captcha-img="true"]')).not.toBeNull();
    });

    // 仅填企业邮箱（不填手机号）亦可通过校验
    fireEvent.input(screen.getByLabelText(/联系人姓名/), { target: { value: '李华' } });
    fireEvent.input(screen.getByLabelText(/企业或组织名称/), { target: { value: '星河数科' } });
    fireEvent.input(screen.getByLabelText('企业邮箱'), { target: { value: 'lihua@xinghe.example.com' } });
    fireEvent.input(screen.getByLabelText(/图形验证码/), { target: { value: 'BAD1' } });
    fireEvent.click(screen.getByRole('button', { name: '提交咨询申请' }));

    // 131012 清空验证码并自动换图
    await waitFor(() => {
      expect(
        document.querySelector<HTMLImageElement>('[data-portal-captcha-img="true"]')?.getAttribute('src'),
      ).toBe(SAMPLE_CAPTCHA_URI_2);
      expect((screen.getByLabelText(/图形验证码/) as HTMLInputElement).value).toBe('');
    });

    // 重新填码并触发 40003
    fireEvent.input(screen.getByLabelText(/图形验证码/), { target: { value: 'OK22' } });
    fireEvent.click(screen.getByRole('button', { name: '提交咨询申请' }));
    await waitFor(() => {
      expect(screen.getByText(/10 秒防重保护/)).toBeInTheDocument();
    });

    // 再次提交触发应用层 200 + code=429 + Retry-After: 25
    fireEvent.click(screen.getByRole('button', { name: '提交咨询申请' }));
    await waitFor(() => {
      const cooldown = document.querySelector('[data-portal-lead-cooldown="true"]');
      expect(cooldown?.textContent).toContain('25');
    });

    unmount();

    // 网关层 HTTP 429 + 131013 关闭态独立验证
    const fetchMock2 = vi.spyOn(globalThis, 'fetch');
    fetchMock2.mockResolvedValueOnce(
      makeJsonResponse({ code: 429, msg: '网关限流', data: null }, 429, { 'Retry-After': '40' }),
    );
    const { unmount: unmount2 } = renderContactStub(
      baseContactLoaderData,
      makeLayoutData({ leadCaptchaEnabled: false }),
    );
    await waitFor(() => {
      expect(screen.getByLabelText(/联系人姓名/)).toBeInTheDocument();
    });
    fireEvent.input(screen.getByLabelText(/联系人姓名/), { target: { value: '王五' } });
    fireEvent.input(screen.getByLabelText(/企业或组织名称/), { target: { value: '恒远科技' } });
    fireEvent.input(screen.getByLabelText('企业邮箱'), { target: { value: 'w@hy.example.com' } });
    fireEvent.click(screen.getByRole('button', { name: '提交咨询申请' }));
    await waitFor(() => {
      expect(document.querySelector('[data-portal-lead-cooldown="true"]')?.textContent).toContain('40');
    });
    unmount2();

    // leadEnabled=false 静态关闭态
    renderContactStub(baseContactLoaderData, makeLayoutData({ leadEnabled: false }));
    await waitFor(() => {
      expect(document.querySelector('[data-portal-lead-disabled="true"]')).not.toBeNull();
      expect(screen.getByText('当前暂未开放线上留资')).toBeInTheDocument();
    });
  });
});

describe('/downloads 签链下载刷新与 /docs/:slug 移动抽屉交互（接缝二）', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('/downloads 点击下载调用同源代理并即时局部刷新 downloadCount', async () => {
    const layoutData = makeLayoutData({}, { siteCode: 'acme', locale: null });
    const dlData: DownloadsListLoaderData = {
      page: {
        records: [
          {
            id: 'dl-202',
            categoryId: '1',
            categoryCode: 'manual',
            categoryName: '部署手册',
            title: '多租户门户部署手册',
            summary: '涵盖 Nginx 双跳代理配置',
            coverUrl: null,
            fileName: 'portal-deploy.pdf',
            fileExt: 'pdf',
            fileSize: 2_097_152,
            versionLabel: 'v1.6',
            sort: 1,
            downloadCount: 88,
            updateTime: '2027-01-01 08:00:00',
          },
        ],
        total: 1,
        size: 12,
        current: 1,
        pages: 1,
      },
      categories: [{ code: 'manual', name: '部署手册' }],
      activeCategory: '',
      keyword: '',
    };

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      makeJsonResponse({
        code: 200,
        msg: 'ok',
        data: {
          id: 'dl-202',
          url: '/storage/local/download?token=t_202',
          fileName: 'portal-deploy.pdf',
          fileExt: 'pdf',
          fileSize: 2_097_152,
          downloadCount: 89,
          presigned: false,
          expiresInSeconds: 300,
        },
      }),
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
            path: 'downloads',
            loader: () => dlData,
            Component: DownloadsListRoute as never,
          },
        ],
      },
    ]);

    render(<Stub initialEntries={['/s/acme/downloads']} />);

    await waitFor(() => {
      expect(screen.getByText('88 次下载')).toBeInTheDocument();
    });

    fireEvent.click(document.querySelector('[data-portal-download-btn="dl-202"]')!);

    await waitFor(() => {
      expect(screen.getByText('89 次下载')).toBeInTheDocument();
      expect(clickSpy).toHaveBeenCalledTimes(1);
    });
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('x-portal-site-code')).toBe('acme');
  });

  it('/docs/:slug 移动端目录抽屉正常开合，且未分类 general 节点与 TOC 锚点渲染正确', async () => {
    const layoutData = makeLayoutData({}, { siteCode: null, locale: null });
    const compiled: CompiledMarkdownResult = {
      ast: {
        type: 'root',
        children: [
          {
            type: 'element',
            tagName: 'h2',
            properties: { id: 'env-setup' },
            children: [{ type: 'text', value: '环境准备' }],
          },
        ],
      },
      toc: [{ id: 'env-setup', text: '环境准备', depth: 2 }],
      truncated: false,
      contentHash: 'doc-hash',
    };

    const docsData: DocsDetailLoaderData = {
      docTree: [
        {
          categoryId: '0',
          parentId: '0',
          code: 'general',
          name: '文档',
          sort: 9999,
          status: 1,
          children: [],
          docs: [
            {
              id: 'd-gen',
              categoryId: null,
              slug: 'env-guide',
              title: '环境配置说明',
              status: 'PUBLISHED',
              sort: 1,
              availableLocales: ['zh-CN'],
            },
          ],
        },
      ],
      entry: {
        id: 'd-gen',
        entryType: 'DOC',
        categoryId: null,
        categoryCode: null,
        categoryName: null,
        slug: 'env-guide',
        localeCode: 'zh-CN',
        status: 'PUBLISHED',
        title: '环境配置说明',
        summary: '本地环境与依赖说明',
        contentMd: '## 环境准备',
        coverUrl: null,
        isPinned: 0,
        isFeatured: 0,
        sort: 1,
        viewCount: 10,
        publishTime: '2027-01-01 08:00:00',
        updateTime: '2027-01-01 08:00:00',
        seoTitle: null,
        seoDescription: null,
        seoKeywords: null,
        extra: null,
        extraI18n: null,
        relatedProducts: [],
        relatedCases: [],
        relatedDownloads: [],
        prevEntry: null,
        nextEntry: null,
        previewMode: false,
      },
      compiled,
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
            path: 'docs/:slug',
            loader: () => docsData,
            Component: DocsDetailRoute as never,
          },
        ],
      },
    ]);

    render(<Stub initialEntries={['/docs/env-guide']} />);

    await waitFor(() => {
      expect(document.querySelector('[data-portal-doc-category="general"]')).not.toBeNull();
      expect(screen.getByRole('link', { name: '环境准备' })).toHaveAttribute('href', '#env-setup');
    });

    // 打开并关闭移动端文档目录抽屉
    fireEvent.click(screen.getByRole('button', { name: '打开文档目录' }));
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '关闭文档目录' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: '关闭文档目录' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });
});
