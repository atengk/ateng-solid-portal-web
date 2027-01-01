/**
 * 门户内置静态双语 UI 词典与 ext-i18n 受控覆写合并工具（纯同构模块，零后端强依赖）。
 * 后端开启 ext-i18n 时仅允许覆写以 `portal.` 开头的命名空间词条，严禁污染非门户系统键。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export type PortalUiMessages = Record<string, string>;

const PORTAL_KEY_PREFIX = 'portal.';

export const BUILTIN_ZH_CN_MESSAGES: Readonly<PortalUiMessages> = {
  'portal.nav.home': '首页',
  'portal.nav.products': '产品与方案',
  'portal.nav.cases': '客户案例',
  'portal.nav.news': '新闻与公告',
  'portal.nav.docs': '帮助文档',
  'portal.nav.downloads': '资料下载',
  'portal.nav.contact': '联系咨询',
  'portal.nav.search': '站内搜索',
  'portal.nav.mainLabel': '主导航',
  'portal.nav.mobileLabel': '移动端主导航',
  'portal.nav.skipToContent': '跳至正文内容',
  'portal.nav.menuOpen': '打开导航菜单',
  'portal.nav.menuClose': '关闭导航菜单',
  'portal.footer.solutionsGroup': '产品与案例',
  'portal.footer.resourcesGroup': '文档与资源',
  'portal.footer.connectGroup': '动态与联系',
  'portal.theme.switchLabel': '切换主题模式',
  'portal.theme.system': '跟随系统',
  'portal.theme.light': '浅色模式',
  'portal.theme.dark': '深色模式',
  'portal.locale.switch': '切换语言',
  'portal.preview.banner': '当前处于草稿预览模式，页面未缓存且禁止搜索引擎收录',
  'portal.preview.exit': '退出预览',
  'portal.error.notFoundTitle': '页面不存在或暂不可访问',
  'portal.error.notFoundDesc': '请检查访问域名与路径是否正确，或返回站点首页继续浏览。',
  'portal.error.previewExpiredTitle': '草稿预览令牌无效或已过期',
  'portal.error.previewExpiredDesc': '请返回管理后台重新生成预览链接，或点击下方按钮访问线上正式页面。',
  'portal.error.maintenanceTitle': '站点正在维护升级中',
  'portal.error.maintenanceDesc': '我们正在进行例行升级维护，请稍后再试。',
  'portal.error.unavailableTitle': '服务暂时不可用',
  'portal.error.unavailableDesc': '门户内容服务正在启动或短暂波动，请稍后刷新重试。',
  'portal.action.backHome': '返回首页',
  'portal.action.retry': '刷新重试',
  'portal.action.visitLive': '访问线上正式版',
  'portal.code.copy': '复制代码',
  'portal.code.copied': '已复制',
  'portal.code.copyFailed': '复制失败',
  'portal.markdown.truncated': '正文内容超过 512KB 安全渲染上限，已自动降级为提示信息。',
  'portal.home.viewAll': '查看全部',
  'portal.home.readDetail': '查看详情',
  'portal.home.specsCountSuffix': '项参数',
  'portal.home.pinned': '置顶',
  'portal.home.newsTypeNews': '新闻资讯',
  'portal.home.newsTypeNotice': '企业公告',
  'portal.home.faqExpandAll': '全部展开',
  'portal.home.faqCollapseAll': '全部收起',
  'portal.home.emptyTitle': '欢迎访问',
  'portal.home.emptyDesc': '当前站点尚未发布首页内容区块，您可以通过下方快捷入口浏览业务频道或联系我们。',
  'portal.home.exploreProducts': '浏览产品与方案',
  'portal.home.exploreDocs': '查阅帮助文档',
  'portal.common.allCategories': '全部分类',
  'portal.common.searchPlaceholder': '输入关键词搜索…',
  'portal.common.searchAction': '搜索',
  'portal.common.resetFilters': '重置筛选条件',
  'portal.common.emptyListTitle': '暂无符合条件的内容',
  'portal.common.emptyListDesc': '请尝试切换分类、修改关键词，或一键清空当前筛选条件。',
  'portal.common.prevPage': '上一页',
  'portal.common.nextPage': '下一页',
  'portal.common.prevEntry': '上一篇',
  'portal.common.nextEntry': '下一篇',
  'portal.common.tocTitle': '本页目录',
  'portal.common.views': '次阅读',
  'portal.common.updatedAt': '更新于',
  'portal.common.publishedAt': '发布于',
  'portal.common.downloadsCount': '次下载',
  'portal.common.downloadAction': '立即下载',
  'portal.common.downloading': '获取链接中…',
  'portal.common.downloadStarted': '已开始下载文件',
  'portal.common.downloadFailed': '获取下载链接失败，请稍后重试',
  'portal.products.title': '产品与解决方案',
  'portal.products.subtitle': '按业务场景自由组合、平滑演进的企业级产品矩阵与行业解决方案。',
  'portal.products.specsTitle': '核心规格与技术参数',
  'portal.products.relatedCases': '关联客户案例',
  'portal.products.relatedDownloads': '相关资料下载',
  'portal.products.consultAction': '咨询此方案',
  'portal.cases.title': '客户案例',
  'portal.cases.subtitle': '来自各行业标杆客户的真实落地实践与可量化业务成效。',
  'portal.cases.metricsTitle': '核心量化成效',
  'portal.cases.relatedProducts': '采用的方案与产品',
  'portal.cases.consultAction': '预约同款方案演示',
  'portal.news.title': '新闻与公告',
  'portal.news.subtitle': '了解最新产品发版、企业动态、安全通告与工程实践分享。',
  'portal.news.tabAll': '全部',
  'portal.news.tabNews': '新闻资讯',
  'portal.news.tabNotice': '企业公告',
  'portal.news.source': '来源',
  'portal.news.author': '作者',
  'portal.search.title': '站内全文检索',
  'portal.search.subtitle': '跨产品方案、客户案例、新闻资讯、企业公告与帮助文档一站式检索。',
  'portal.search.placeholder': '输入产品名称、行业案例、公告或文档关键词…',
  'portal.search.promptTitle': '请输入关键词开始检索',
  'portal.search.promptDesc': '支持在产品、案例、新闻、公告与帮助文档中快速定位所需内容。',
  'portal.search.noResultsTitle': '未找到匹配内容',
  'portal.search.noResultsDesc': '换个关键词或切换至「全部」类型重试。',
  'portal.search.totalPrefix': '共找到',
  'portal.search.totalSuffix': '条相关结果',
  'portal.search.typeAll': '全部',
  'portal.search.typeProduct': '产品与方案',
  'portal.search.typeCase': '客户案例',
  'portal.search.typeNews': '新闻资讯',
  'portal.search.typeNotice': '企业公告',
  'portal.search.typeDoc': '帮助文档',
};

export const BUILTIN_EN_US_MESSAGES: Readonly<PortalUiMessages> = {
  'portal.nav.home': 'Home',
  'portal.nav.products': 'Products',
  'portal.nav.cases': 'Case Studies',
  'portal.nav.news': 'News & Notices',
  'portal.nav.docs': 'Documentation',
  'portal.nav.downloads': 'Downloads',
  'portal.nav.contact': 'Contact Us',
  'portal.nav.search': 'Search',
  'portal.nav.mainLabel': 'Primary navigation',
  'portal.nav.mobileLabel': 'Mobile navigation',
  'portal.nav.skipToContent': 'Skip to main content',
  'portal.nav.menuOpen': 'Open navigation menu',
  'portal.nav.menuClose': 'Close navigation menu',
  'portal.footer.solutionsGroup': 'Solutions',
  'portal.footer.resourcesGroup': 'Resources',
  'portal.footer.connectGroup': 'Connect',
  'portal.theme.switchLabel': 'Switch color theme',
  'portal.theme.system': 'System',
  'portal.theme.light': 'Light',
  'portal.theme.dark': 'Dark',
  'portal.locale.switch': 'Switch language',
  'portal.preview.banner': 'Draft Preview Mode — Uncached and excluded from search indexing',
  'portal.preview.exit': 'Exit Preview',
  'portal.error.notFoundTitle': 'Page Not Found',
  'portal.error.notFoundDesc': 'The requested domain or page could not be found or is currently unavailable.',
  'portal.error.previewExpiredTitle': 'Preview Token Expired or Invalid',
  'portal.error.previewExpiredDesc': 'Generate a new preview link from the admin console, or open the live page below.',
  'portal.error.maintenanceTitle': 'Site Under Maintenance',
  'portal.error.maintenanceDesc': 'We are performing scheduled maintenance. Please check back shortly.',
  'portal.error.unavailableTitle': 'Service Temporarily Unavailable',
  'portal.error.unavailableDesc': 'The portal content service is temporarily unreachable. Please try again shortly.',
  'portal.action.backHome': 'Back to Home',
  'portal.action.retry': 'Retry',
  'portal.action.visitLive': 'Open Live Version',
  'portal.code.copy': 'Copy code',
  'portal.code.copied': 'Copied',
  'portal.code.copyFailed': 'Copy failed',
  'portal.markdown.truncated':
    'Content exceeds the 512KB safe rendering limit and has been safely downgraded.',
  'portal.home.viewAll': 'View All',
  'portal.home.readDetail': 'Explore',
  'portal.home.specsCountSuffix': 'specs',
  'portal.home.pinned': 'Pinned',
  'portal.home.newsTypeNews': 'News',
  'portal.home.newsTypeNotice': 'Notice',
  'portal.home.faqExpandAll': 'Expand all',
  'portal.home.faqCollapseAll': 'Collapse all',
  'portal.home.emptyTitle': 'Welcome to',
  'portal.home.emptyDesc':
    'No homepage blocks have been published yet. Explore our channels or reach out to our team below.',
  'portal.home.exploreProducts': 'Explore Products',
  'portal.home.exploreDocs': 'Browse Documentation',
  'portal.common.allCategories': 'All Categories',
  'portal.common.searchPlaceholder': 'Filter by keyword…',
  'portal.common.searchAction': 'Search',
  'portal.common.resetFilters': 'Reset Filters',
  'portal.common.emptyListTitle': 'No matching items found',
  'portal.common.emptyListDesc': 'Try choosing another category, adjusting keywords, or resetting active filters.',
  'portal.common.prevPage': 'Previous',
  'portal.common.nextPage': 'Next',
  'portal.common.prevEntry': 'Previous',
  'portal.common.nextEntry': 'Next',
  'portal.common.tocTitle': 'On This Page',
  'portal.common.views': 'views',
  'portal.common.updatedAt': 'Updated',
  'portal.common.publishedAt': 'Published',
  'portal.common.downloadsCount': 'downloads',
  'portal.common.downloadAction': 'Download',
  'portal.common.downloading': 'Preparing…',
  'portal.common.downloadStarted': 'Download started',
  'portal.common.downloadFailed': 'Failed to prepare download link. Please try again.',
  'portal.products.title': 'Products & Solutions',
  'portal.products.subtitle': 'Modular enterprise products and industry solutions engineered for long-term scale.',
  'portal.products.specsTitle': 'Specifications & Parameters',
  'portal.products.relatedCases': 'Related Case Studies',
  'portal.products.relatedDownloads': 'Related Downloads',
  'portal.products.consultAction': 'Inquire About This Solution',
  'portal.cases.title': 'Case Studies',
  'portal.cases.subtitle': 'Verified enterprise deployments and measurable business outcomes across industries.',
  'portal.cases.metricsTitle': 'Verified Impact',
  'portal.cases.relatedProducts': 'Products Deployed',
  'portal.cases.consultAction': 'Book a Tailored Demo',
  'portal.news.title': 'News & Notices',
  'portal.news.subtitle': 'Release announcements, official notices, security advisories, and engineering stories.',
  'portal.news.tabAll': 'All',
  'portal.news.tabNews': 'News',
  'portal.news.tabNotice': 'Notices',
  'portal.news.source': 'Source',
  'portal.news.author': 'Author',
  'portal.search.title': 'Site Search',
  'portal.search.subtitle': 'Search across products, case studies, news, notices, and documentation.',
  'portal.search.placeholder': 'Search products, cases, notices, or docs…',
  'portal.search.promptTitle': 'Enter a keyword to search',
  'portal.search.promptDesc': 'Find products, case studies, announcements, and technical documentation.',
  'portal.search.noResultsTitle': 'No matching results',
  'portal.search.noResultsDesc': 'Try a different keyword or switch back to All types.',
  'portal.search.totalPrefix': 'Found',
  'portal.search.totalSuffix': 'matching results',
  'portal.search.typeAll': 'All',
  'portal.search.typeProduct': 'Products',
  'portal.search.typeCase': 'Case Studies',
  'portal.search.typeNews': 'News',
  'portal.search.typeNotice': 'Notices',
  'portal.search.typeDoc': 'Docs',
};

/**
 * 按语种返回内置静态基线词典（en* 命中英文，其余默认简体中文）。
 */
export function getBuiltinPortalMessages(locale: string | undefined | null): PortalUiMessages {
  const lower = locale?.trim().toLowerCase() ?? 'zh-cn';
  if (lower.startsWith('en')) {
    return { ...BUILTIN_EN_US_MESSAGES };
  }
  return { ...BUILTIN_ZH_CN_MESSAGES };
}

/**
 * 将后端 ext-i18n 返回的词条安全合并至静态基线：仅放行 `portal.` 前缀的非空字符串覆写。
 */
export function mergePortalI18nOverrides(
  base: Readonly<PortalUiMessages>,
  remoteMessages: Record<string, unknown> | undefined | null,
): PortalUiMessages {
  const merged: PortalUiMessages = { ...base };
  if (!remoteMessages || typeof remoteMessages !== 'object') {
    return merged;
  }
  for (const [key, value] of Object.entries(remoteMessages)) {
    if (key.startsWith(PORTAL_KEY_PREFIX) && typeof value === 'string' && value.trim().length > 0) {
      merged[key] = value;
    }
  }
  return merged;
}

/**
 * 词条读取辅助函数。
 */
export function translatePortal(messages: Readonly<PortalUiMessages>, key: string, fallback?: string): string {
  return messages[key] ?? fallback ?? key;
}
