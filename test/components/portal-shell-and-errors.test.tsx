// @vitest-environment happy-dom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRoutesStub, data, Outlet } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PortalBootstrapVO, PortalHomeVO } from '~/api/types';
import { BrandMark } from '~/components/BrandMark';
import { PortalErrorView, type PortalErrorPayload } from '~/components/PortalErrorPages';
import { buildLiveUrlWithoutPreviewToken, PortalShell } from '~/components/PortalShell';
import { ThemeSwitcher } from '~/components/ThemeSwitcher';
import { BRAND_CONFIG, type BrandMarkMode } from '~/config/brand';
import { getBuiltinPortalMessages } from '~/lib/i18n';
import { PORTAL_THEME_STORAGE_KEY } from '~/lib/theme';
import HomeRoute from '~/routes/home';
import type { PortalLayoutLoaderData } from '~/routes/portal-layout';

/**
 * 接缝二（页壳与降级页浏览器交互测试，基于 createRoutesStub + happy-dom）：
 * 覆盖两级导航与下拉展开、语种切换保留路径上下文并遵循 Route Scope、
 * 三态主题同步 <meta name="color-scheme">/data-theme/localStorage、
 * @base-ui/react 移动导航抽屉无障碍开合、403 预览失效一键退出预览与首页联调视图渲染。
 *
 * @author Ateng
 * @since 2027-01-01
 */

function makeSampleBootstrap(overrides: Partial<PortalBootstrapVO> = {}): PortalBootstrapVO {
  return {
    siteId: '1001',
    siteCode: 'acme',
    primaryDomain: 'www.acme.example.com',
    defaultLocale: 'zh-CN',
    currentLocale: 'zh-CN',
    enabledLocales: ['zh-CN', 'en-US'],
    siteName: '云升智造',
    siteTagline: '企业级工业云与数字门户平台',
    slogan: null,
    seoTitleSuffix: '云升智造',
    seoDescription: null,
    seoKeywords: null,
    themePrimaryColor: '#0F766E',
    defaultColorMode: 'system',
    logoUrl: null,
    darkLogoUrl: null,
    faviconUrl: null,
    icpNumber: '浙ICP备20270008号-1',
    icpUrl: 'https://beian.miit.gov.cn/',
    policeNumber: '浙公网安备33010602000008号',
    policeUrl: 'https://beian.mps.gov.cn/',
    contactEmail: 'hello@acme.example.com',
    contactPhone: '400-123-4567',
    contactAddress: '杭州市西湖区',
    copyrightText: '© 2027 云升智造',
    footerSummary: '专注企业官网与内容协作基础设施。',
    socialLinks: [],
    headerNavs: [
      {
        id: '1',
        parentId: '0',
        position: 'HEADER',
        title: '产品体系',
        linkType: 'GROUP',
        linkUrl: null,
        openNewTab: false,
        sort: 1,
        visible: true,
        children: [
          {
            id: '11',
            parentId: '1',
            position: 'HEADER',
            title: '工业云平台',
            linkType: 'INTERNAL',
            linkUrl: '/products/cloud',
            openNewTab: false,
            sort: 1,
            visible: true,
            children: [],
          },
          {
            id: '12',
            parentId: '1',
            position: 'HEADER',
            title: '开发者社区',
            linkType: 'EXTERNAL',
            linkUrl: 'https://community.acme.example.com',
            openNewTab: true,
            sort: 2,
            visible: true,
            children: [],
          },
        ],
      },
      {
        id: '2',
        parentId: '0',
        position: 'HEADER',
        title: '帮助文档',
        linkType: 'INTERNAL',
        linkUrl: '/docs',
        openNewTab: false,
        sort: 2,
        visible: true,
        children: [],
      },
    ],
    footerNavs: [
      {
        id: '20',
        parentId: '0',
        position: 'FOOTER',
        title: '关于我们',
        linkType: 'GROUP',
        linkUrl: null,
        openNewTab: false,
        sort: 1,
        visible: true,
        children: [
          {
            id: '21',
            parentId: '20',
            position: 'FOOTER',
            title: '公司介绍',
            linkType: 'INTERNAL',
            linkUrl: '/pages/about',
            openNewTab: false,
            sort: 1,
            visible: true,
            children: [],
          },
        ],
      },
    ],
    leadEnabled: true,
    leadCaptchaEnabled: true,
    siteVersion: 1,
    previewMode: false,
    ...overrides,
  };
}

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  document.head.innerHTML = '<meta name="color-scheme" content="light dark">';
});

afterEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

describe('PortalShell 页壳与多语种/抽屉交互', () => {
  it('渲染两级导航下拉、双备案页脚并保持语种切换器遵循 Route Scope 保留内层路径上下文', async () => {
    const bootstrap = makeSampleBootstrap({ currentLocale: 'zh-CN' });
    const messages = getBuiltinPortalMessages('zh-CN');

    const Stub = createRoutesStub([
      {
        path: '/s/:siteCode/*',
        Component() {
          return (
            <PortalShell
              bootstrap={bootstrap}
              scope={{ siteCode: 'acme', locale: null }}
              messages={messages}
              previewMode={false}
            >
              <div>产品详情正文</div>
            </PortalShell>
          );
        },
      },
    ]);

    render(<Stub initialEntries={['/s/acme/products/cloud?tab=specs']} />);

    // 1. 桌面端一级与二级导航展开
    const docsLink = screen.getByRole('link', { name: '帮助文档' });
    expect(docsLink).toHaveAttribute('href', '/s/acme/docs');

    const dropdownTrigger = screen.getByRole('button', { name: '产品体系' });
    fireEvent.click(dropdownTrigger);

    await waitFor(() => {
      const subItem = screen.getByRole('menuitem', { name: '工业云平台' });
      expect(subItem).toHaveAttribute('href', '/s/acme/products/cloud');
    });

    // 2. 语种切换器保留当前 /products/cloud?tab=specs 与 /s/acme 作用域
    const localeTrigger = screen.getByRole('button', { name: '切换语言' });
    fireEvent.click(localeTrigger);

    await waitFor(() => {
      const enOption = screen.getByRole('menuitem', { name: /English/i });
      expect(enOption).toHaveAttribute('href', '/s/acme/en-US/products/cloud?tab=specs');
      const zhOption = screen.getByRole('menuitem', { name: /简体中文/i });
      expect(zhOption).toHaveAttribute('href', '/s/acme/products/cloud?tab=specs');
    });

    // 3. 双备案页脚合规链接与顶栏搜索/联系入口
    const headerSearchLink = document.querySelector<HTMLAnchorElement>('[data-portal-header-search="true"]');
    expect(headerSearchLink).not.toBeNull();
    expect(headerSearchLink?.getAttribute('href')).toBe('/s/acme/search');

    const headerContactLink = document.querySelector<HTMLAnchorElement>('[data-portal-header-contact="true"]');
    expect(headerContactLink).not.toBeNull();
    expect(headerContactLink?.getAttribute('href')).toBe('/s/acme/contact');

    const icpLink = screen.getByRole('link', { name: '浙ICP备20270008号-1' });
    expect(icpLink).toHaveAttribute('target', '_blank');
    expect(icpLink).toHaveAttribute('rel', 'noopener noreferrer');

    const policeLink = screen.getByRole('link', { name: '浙公网安备33010602000008号' });
    expect(policeLink).toHaveAttribute('target', '_blank');
    expect(policeLink).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('空 headerNavs/footerNavs 时自动回退内置标准业务导航，配置后台导航后 100% 切换为后台树，且 leadEnabled 精准门控联系入口', async () => {
    const messages = getBuiltinPortalMessages('zh-CN');

    // 场景 A：空导航 + leadEnabled=false -> 自动回退 6 项内置顶栏导航与确定存在的根页脚组，且顶栏/抽屉/页脚均隐藏联系入口
    const emptyNavBootstrap = makeSampleBootstrap({
      headerNavs: [],
      footerNavs: [],
      leadEnabled: false,
    });

    const EmptyStub = createRoutesStub([
      {
        path: '/en-US/*',
        Component() {
          return (
            <PortalShell
              bootstrap={{ ...emptyNavBootstrap, currentLocale: 'en-US' }}
              scope={{ siteCode: null, locale: 'en-US' }}
              messages={messages}
            >
              <div>空导航开箱验证</div>
            </PortalShell>
          );
        },
      },
    ]);

    const { unmount } = render(<EmptyStub initialEntries={['/en-US/products']} />);

    const mainNav = screen.getByRole('navigation', { name: '主导航' });
    const navLinks = Array.from(mainNav.querySelectorAll('a'));
    expect(navLinks.map((a) => a.getAttribute('href'))).toEqual([
      '/en-US',
      '/en-US/products',
      '/en-US/cases',
      '/en-US/news',
      '/en-US/docs',
      '/en-US/downloads',
    ]);

    // 顶栏显示搜索入口、隐藏联系按钮（leadEnabled=false）
    expect(document.querySelector('[data-portal-header-search="true"]')?.getAttribute('href')).toBe(
      '/en-US/search',
    );
    expect(document.querySelector('[data-portal-header-contact="true"]')).toBeNull();

    // 打开移动抽屉：包含站内搜索，不含联系按钮
    fireEvent.click(screen.getByRole('button', { name: '打开导航菜单' }));
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(document.querySelector('[data-portal-drawer-search="true"]')?.getAttribute('href')).toBe(
        '/en-US/search',
      );
      expect(document.querySelector('[data-portal-drawer-contact="true"]')).toBeNull();
    });

    // 页脚回退仅包含确定存在的根业务路由，不含未创建的 /pages/* 死链与联系页
    const footer = document.querySelector('footer');
    const footerHrefs = Array.from(footer?.querySelectorAll('a') ?? []).map((a) =>
      a.getAttribute('href'),
    );
    expect(footerHrefs).toContain('/en-US/products');
    expect(footerHrefs).toContain('/en-US/downloads');
    expect(footerHrefs).toContain('/en-US/search');
    expect(footerHrefs.some((href) => href?.includes('/pages/'))).toBe(false);
    expect(footerHrefs).not.toContain('/en-US/contact');

    unmount();

    // 场景 B：后台一旦配置任意页头导航项 -> 100% 切回后台导航树，同时 leadEnabled=true 时顶栏与抽屉均呈现联系入口
    const configuredBootstrap = makeSampleBootstrap({
      headerNavs: [
        {
          id: 'custom-1',
          parentId: '0',
          position: 'HEADER',
          title: '定制生态',
          linkType: 'INTERNAL',
          linkUrl: '/pages/eco',
          openNewTab: false,
          sort: 1,
          visible: true,
          children: [],
        },
      ],
      leadEnabled: true,
    });

    const ConfiguredStub = createRoutesStub([
      {
        path: '/',
        Component() {
          return (
            <PortalShell
              bootstrap={configuredBootstrap}
              scope={{ siteCode: null, locale: null }}
              messages={messages}
            >
              <div>后台导航验证</div>
            </PortalShell>
          );
        },
      },
    ]);

    render(<ConfiguredStub initialEntries={['/']} />);

    const configuredMainNav = screen.getByRole('navigation', { name: '主导航' });
    const configuredLinks = Array.from(configuredMainNav.querySelectorAll('a'));
    expect(configuredLinks).toHaveLength(1);
    expect(configuredLinks[0]?.textContent).toBe('定制生态');
    expect(configuredLinks[0]?.getAttribute('href')).toBe('/pages/eco');
    expect(document.querySelector('[data-portal-header-contact="true"]')?.getAttribute('href')).toBe(
      '/contact',
    );

    fireEvent.click(screen.getByRole('button', { name: '打开导航菜单' }));
    await waitFor(() => {
      expect(document.querySelector('[data-portal-drawer-search="true"]')?.getAttribute('href')).toBe(
        '/search',
      );
      expect(document.querySelector('[data-portal-drawer-contact="true"]')?.getAttribute('href')).toBe(
        '/contact',
      );
    });
  });

  it('通过 @base-ui/react Dialog 移动抽屉无障碍展开并收起导航面板', async () => {
    const bootstrap = makeSampleBootstrap();
    const messages = getBuiltinPortalMessages('zh-CN');

    const Stub = createRoutesStub([
      {
        path: '/',
        Component() {
          return (
            <PortalShell
              bootstrap={bootstrap}
              scope={{ siteCode: null, locale: null }}
              messages={messages}
            >
              <div>首页主体</div>
            </PortalShell>
          );
        },
      },
    ]);

    render(<Stub initialEntries={['/']} />);

    expect(screen.queryByRole('dialog')).toBeNull();

    const openBtn = screen.getByRole('button', { name: '打开导航菜单' });
    fireEvent.click(openBtn);

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '关闭导航菜单' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: '关闭导航菜单' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });
});

describe('ThemeSwitcher 三态主题切换', () => {
  it('同步更新 <meta name="color-scheme">、html[data-theme] 与 localStorage，切回 system 时清除存储键', () => {
    const messages = getBuiltinPortalMessages('zh-CN');

    render(<ThemeSwitcher defaultColorMode="system" messages={messages} variant="segmented" />);

    const darkRadio = screen.getByRole('radio', { name: '深色模式' });
    const lightRadio = screen.getByRole('radio', { name: '浅色模式' });
    const systemRadio = screen.getByRole('radio', { name: '跟随系统' });

    fireEvent.click(darkRadio);
    expect(document.querySelector('meta[name="color-scheme"]')?.getAttribute('content')).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(window.localStorage.getItem(PORTAL_THEME_STORAGE_KEY)).toBe('dark');

    fireEvent.click(lightRadio);
    expect(document.querySelector('meta[name="color-scheme"]')?.getAttribute('content')).toBe('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(window.localStorage.getItem(PORTAL_THEME_STORAGE_KEY)).toBe('light');

    fireEvent.click(systemRadio);
    expect(document.querySelector('meta[name="color-scheme"]')?.getAttribute('content')).toBe(
      'light dark',
    );
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(window.localStorage.getItem(PORTAL_THEME_STORAGE_KEY)).toBeNull();
  });
});

describe('403 预览失效页与首页底盘联调视图', () => {
  it('403 预览失效页提供一键移除 previewToken 的线上正式版链接且保留其他查询参数', async () => {
    expect(buildLiveUrlWithoutPreviewToken('/en-US/docs/start', '?previewToken=ptk_1&tab=api')).toBe(
      '/en-US/docs/start?tab=api',
    );

    const Stub = createRoutesStub([
      {
        path: '/en-US/docs/start',
        loader() {
          throw data<PortalErrorPayload>(
            {
              kind: 'preview-403',
              code: 131018,
              neutral: true,
              message: '预览令牌已失效',
            },
            { status: 403 },
          );
        },
        Component: () => null,
        ErrorBoundary({ error }) {
          return <PortalErrorView error={error} />;
        },
      },
    ]);

    render(<Stub initialEntries={['/en-US/docs/start?previewToken=ptk_expired&tab=api']} />);

    await waitFor(() => {
      const visitLive = screen.getByRole('link', { name: '访问线上正式版' });
      expect(visitLive).toHaveAttribute('href', '/en-US/docs/start?tab=api');
    });
  });

  it('正式首页路由同时呈现运行态站点页壳与受控结构化区块内容', async () => {
    const bootstrap = makeSampleBootstrap();
    const messages = getBuiltinPortalMessages('zh-CN');
    const homeData: PortalHomeVO = {
      siteId: '1001',
      siteCode: 'acme',
      currentLocale: 'zh-CN',
      siteVersion: 1,
      previewMode: false,
      blocks: [
        {
          id: 'blk-hero',
          blockType: 'hero',
          blockCode: 'home-hero',
          status: 'PUBLISHED',
          sort: 1,
          localeCode: 'zh-CN',
          title: '云升智造数字化门户',
          subtitle: '面向工业企业的稳定多租户官网基座',
          config: {},
          content: {
            primaryCta: { label: '预约演示', href: '/contact' },
          },
          embeddedItems: [],
        },
      ],
    };

    const layoutData: PortalLayoutLoaderData = {
      scope: { siteCode: null, locale: null },
      siteHostKey: 'host:www.acme.example.com',
      bootstrap,
      messages,
      previewMode: false,
      canonicalOrigin: 'https://www.acme.example.com',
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
            index: true,
            loader: () => ({ home: homeData }),
            Component: HomeRoute as never,
          },
        ],
      },
    ]);

    render(<Stub initialEntries={['/']} />);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: '云升智造数字化门户' }),
      ).toBeInTheDocument();
      expect(screen.getByRole('link', { name: '预约演示' })).toHaveAttribute('href', '/contact');
    });
  });

  it('503 静态兜底态下 BrandMark 正确渲染白标自定义 Logo 而不退回默认几何标', () => {
    const mutableBrand = BRAND_CONFIG as {
      markMode: BrandMarkMode;
      customLogoSrc: string;
    };
    const prevMode = mutableBrand.markMode;
    const prevSrc = mutableBrand.customLogoSrc;
    mutableBrand.markMode = 'custom';
    mutableBrand.customLogoSrc = '/brand-logo.svg';

    try {
      render(
        <BrandMark
          logoUrl="https://tenant.example.com/runtime-logo.png"
          siteName="测试白标"
          forceStaticFallback
        />,
      );
      const img = screen.getByRole('img', { name: '测试白标' });
      expect(img).toHaveAttribute('src', '/brand-logo.svg');
    } finally {
      mutableBrand.markMode = prevMode;
      mutableBrand.customLogoSrc = prevSrc;
    }
  });
});
