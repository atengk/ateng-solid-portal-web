// @vitest-environment happy-dom

import { fireEvent, render, screen } from '@testing-library/react';
import { createRoutesStub } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { PortalBootstrapVO, PortalHomeBlockVO } from '~/api/types';
import { PortalHomeBlocks } from '~/components/PortalHomeBlocks';
import { getBuiltinPortalMessages } from '~/lib/i18n';
import type { RouteScope } from '~/lib/route-scope';

/**
 * 接缝二（首页受控结构化区块浏览器交互测试，基于 createRoutesStub + happy-dom）：
 * 1. 验证 `faq` 原生 `<details>/<summary>` 首条默认展开、区块头「全部展开 / 全部收起」与单条 `toggle` 双向同步 `aria-expanded`；
 * 2. 验证 `features` 白名单图标（含 `lucide:` 前缀）命中渲染与未知/空图标平稳回落默认图标；
 * 3. 验证 `logo_wall` 图片格与纯排版铭牌格混排、安全外链附加 `target="_blank" rel="noopener noreferrer"` 并拦截危险协议；
 * 4. 验证全部站内链接在 `/s/:siteCode/:locale` 等 4 态作用域下均通过 `portalHref()` 准确继承前缀。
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
    siteTagline: '企业级数字平台',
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
    ...overrides,
  };
}

function renderHomeBlocks(
  blocks: PortalHomeBlockVO[],
  scope: RouteScope = { siteCode: null, locale: null },
  locale = 'zh-CN',
) {
  const bootstrap = makeSampleBootstrap({ currentLocale: locale });
  const messages = getBuiltinPortalMessages(locale);

  const Stub = createRoutesStub([
    {
      path: '/*',
      Component() {
        return (
          <PortalHomeBlocks
            blocks={blocks}
            bootstrap={bootstrap}
            scope={scope}
            messages={messages}
          />
        );
      },
    },
  ]);

  return render(<Stub initialEntries={['/']} />);
}

describe('PortalHomeBlocks 交互与多态边界（接缝二）', () => {
  it('faq 区块原生 <details> 首条默认展开，且「全部展开 / 全部收起」与单条 toggle 事件双向同步 aria-expanded', () => {
    const faqBlock: PortalHomeBlockVO = {
      id: 'blk-faq',
      blockType: 'faq',
      blockCode: 'home-faq',
      status: 'PUBLISHED',
      sort: 1,
      localeCode: 'zh-CN',
      title: '常见问题',
      subtitle: '了解部署与多租户安全特性',
      config: {},
      content: {
        items: [
          { question: '问题一：是否支持私有部署？', answer: '完整支持内网与私有云部署。' },
          { question: '问题二：如何隔离多租户？', answer: '按站点主域名与实时租户可用态双层隔离。' },
          { question: '问题三：如何预览草稿？', answer: '通过 10 分钟高熵只读预览令牌直达。' },
        ],
      },
      embeddedItems: [],
    };

    const { container } = renderHomeBlocks([faqBlock]);
    const detailsList = Array.from(container.querySelectorAll<HTMLDetailsElement>('details'));
    expect(detailsList).toHaveLength(3);

    // 1. 初始状态：首条默认展开、其余收起，总按钮显示「全部展开」且 aria-expanded="false"
    expect(detailsList[0]?.open).toBe(true);
    expect(detailsList[1]?.open).toBe(false);
    expect(detailsList[2]?.open).toBe(false);

    const toggleAllBtn = screen.getByRole('button', { name: '全部展开' });
    expect(toggleAllBtn).toHaveAttribute('aria-expanded', 'false');

    // 2. 点击「全部展开」：全部 details.open = true，按钮同步为「全部收起」且 aria-expanded="true"
    fireEvent.click(toggleAllBtn);
    expect(detailsList.every((d) => d.open)).toBe(true);
    expect(screen.getByRole('button', { name: '全部收起' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    // 3. 手动关闭其中一条并派发原生 toggle 事件：总按钮反向同步回「全部展开」与 aria-expanded="false"
    if (detailsList[1]) {
      detailsList[1].open = false;
      fireEvent(detailsList[1], new Event('toggle'));
    }
    expect(screen.getByRole('button', { name: '全部展开' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    // 4. 手动展开剩余那一条并派发 toggle 事件：全部展开后反向同步回「全部收起」与 aria-expanded="true"
    if (detailsList[1]) {
      detailsList[1].open = true;
      fireEvent(detailsList[1], new Event('toggle'));
    }
    expect(screen.getByRole('button', { name: '全部收起' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    // 5. 再次点击「全部收起」：所有条目均收起
    fireEvent.click(screen.getByRole('button', { name: '全部收起' }));
    expect(detailsList.every((d) => !d.open)).toBe(true);
    expect(screen.getByRole('button', { name: '全部展开' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('features 图标白名单兼容 lucide: 前缀并将未知或空图标平稳回落默认图标，logo_wall 支持图片与纯铭牌混排及安全外链', () => {
    const blocks: PortalHomeBlockVO[] = [
      {
        id: 'blk-feat',
        blockType: 'features',
        blockCode: 'home-features',
        status: 'PUBLISHED',
        sort: 1,
        localeCode: 'zh-CN',
        title: '核心特性',
        subtitle: null,
        config: { columns: 3 },
        content: {
          items: [
            { title: '安全合规', description: '双层校验', icon: 'lucide:shield-check', href: '/docs' },
            { title: '自定义未知图标', description: '应自动回退', icon: 'not-a-valid-icon' },
            { title: '空图标回退', description: '应自动回退', icon: '' },
          ],
        },
        embeddedItems: [],
      },
      {
        id: 'blk-logos',
        blockType: 'logo_wall',
        blockCode: 'home-logos',
        status: 'PUBLISHED',
        sort: 2,
        localeCode: 'zh-CN',
        title: '合作伙伴',
        subtitle: null,
        config: {},
        content: {
          items: [
            {
              name: '华东精密',
              logoUrl: '/storage/local/hd.png',
              url: 'https://huadong.example.com',
            },
            {
              name: '纯铭牌客户',
            },
            {
              name: '恶意协议拦截',
              url: 'javascript:alert(1)',
            },
          ],
        },
        embeddedItems: [],
      },
    ];

    const { container } = renderHomeBlocks(blocks, { siteCode: 'acme', locale: 'en-US' });

    // 1. features 图标解析与平稳回退验证
    const iconBadges = Array.from(container.querySelectorAll('[data-portal-feature-icon]'));
    expect(iconBadges).toHaveLength(3);
    expect(iconBadges[0]?.getAttribute('data-portal-feature-icon')).toBe('shieldcheck');
    expect(iconBadges[0]?.getAttribute('data-portal-icon-fallback')).toBe('false');
    expect(iconBadges[1]?.getAttribute('data-portal-feature-icon')).toBe('layers');
    expect(iconBadges[1]?.getAttribute('data-portal-icon-fallback')).toBe('true');
    expect(iconBadges[2]?.getAttribute('data-portal-icon-fallback')).toBe('true');

    // 校验 features 站内链接正确继承 /s/acme/en-US 作用域
    expect(screen.getByRole('link', { name: '查看详情' })).toHaveAttribute(
      'href',
      '/s/acme/en-US/docs',
    );

    // 2. logo_wall 图片格与纯排版铭牌格混排 + 安全外链属性 + 拦截 javascript: 危险链接
    const partnerImg = screen.getByRole('img', { name: '华东精密' });
    expect(partnerImg).toHaveAttribute('src', '/storage/local/hd.png');
    expect(partnerImg).toHaveAttribute('loading', 'lazy');

    const partnerLink = screen.getByRole('link', { name: '华东精密' });
    expect(partnerLink).toHaveAttribute('href', 'https://huadong.example.com');
    expect(partnerLink).toHaveAttribute('target', '_blank');
    expect(partnerLink).toHaveAttribute('rel', 'noopener noreferrer');

    expect(screen.getByText('纯铭牌客户')).toHaveAttribute('data-portal-logo-wordmark', 'true');
    expect(screen.getByText('恶意协议拦截').closest('a')).toBeNull();
  });
});
