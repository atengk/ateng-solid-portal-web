import { Select } from '@base-ui/react/select';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  Loader2,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { data, Link, useLocation, type HeadersArgs } from 'react-router';
import { z } from 'zod';
import { EXT_PORTAL_ERROR_CODES, PortalApiError } from '~/api/errors';
import { fetchPortalCaptcha, submitPortalLead } from '~/api/proxy-client';
import type { PortalCaptchaVO, PortalLeadSubmitVO, PortalLeadType } from '~/api/types';
import {
  PortalBreadcrumbs,
  usePortalLayoutContext,
} from '~/components/PortalChannelPrimitives';
import { getBuiltinPortalMessages, translatePortal, type PortalUiMessages } from '~/lib/i18n';
import {
  createPortalRouteClient,
  mergePortalRouteHeaders,
  PORTAL_PRIVATE_NO_STORE,
} from '~/lib/portal-route.server';
import { portalHref } from '~/lib/route-scope';
import {
  buildBreadcrumbJsonLd,
  buildCanonicalAbsoluteUrl,
  buildCanonicalLocalizedPath,
  buildContactPageJsonLd,
  buildPortalMeta,
  extractPortalLayoutMatch,
  type PortalJsonLdNode,
} from '~/lib/seo';
import type { Route } from './+types/contact';

/**
 * 五层防刷商务留资与预约演示路由（/contact）：
 * 1. 路由响应头强制下发 `Cache-Control: private, no-store`，输出 `ContactPage` + `BreadcrumbList` 原生转义 JSON-LD；
 * 2. SSR `loader` 仅轻拉可选意向产品列表（严禁在 SSR 预拉 `/portal/captcha`，防范爬虫空耗限流与 Redis）；
 * 3. 双栏布局（左栏站点直连与加密隐私说明，右栏表单或雪花流水号回执；`leadEnabled=false` 优雅展示关闭态）；
 * 4. 使用 `react-hook-form` + `@hookform/resolvers/zod` + `zod`（v4）对齐后端 `PortalLeadCryptoHelper` 正则校验：
 *    联系人与企业必填、手机/邮箱至少一项（兼容国际 E.164）、失焦延迟校验、持续标签/提示置顶、`aria-invalid`/`aria-describedby`/`aria-live` 及错项自动聚焦；
 * 5. 内置语义隐藏蜜罐 `websiteTrap`、客户端按需懒拉图形验证码（直接使用带 Data URI 前缀的 `imageBase64`，零重复拼接）
 *    并完整处置 `131012` / `131013` / `131014` / `131015` / 双形态 `429 Retry-After` / `40003` / `413`。
 *
 * @author Ateng
 * @since 2027-01-01
 */

/** 与后端 PortalLeadCryptoHelper.PHONE_PATTERN / EMAIL_PATTERN 严格 1:1 对齐 */
const LEAD_PHONE_REGEX = /^\+?[0-9][0-9-]{5,18}[0-9]$/;
const LEAD_EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}$/;
const SAFE_DATA_IMAGE_PREFIX_REGEX = /^data:image\/(?:png|jpeg|jpg|gif|webp|svg\+xml);base64,/i;
const ALLOWED_LEAD_TYPES: ReadonlySet<PortalLeadType> = new Set([
  'DEMO',
  'LICENSE',
  'CUSTOM',
  'OTHER',
]);

export interface ContactProductOption {
  readonly slug: string;
  readonly title: string;
}

export interface ContactLoaderData {
  readonly products: readonly ContactProductOption[];
  readonly prefillLeadType: PortalLeadType;
  readonly prefillProductSlug: string;
  readonly utmSource: string;
  readonly utmMedium: string;
  readonly utmCampaign: string;
}

interface LeadFormValues {
  leadType: PortalLeadType;
  productSlug: string;
  contactName: string;
  companyName: string;
  phone: string;
  email: string;
  requirement: string;
  websiteTrap: string;
  captchaCode: string;
}

function normalizeLeadType(raw: string | null | undefined): PortalLeadType {
  const upper = raw?.trim().toUpperCase() as PortalLeadType | undefined;
  if (upper && ALLOWED_LEAD_TYPES.has(upper)) {
    return upper;
  }
  return 'DEMO';
}

/** 校验后端返回的图形验证码 Data URI 安全前缀，绝不重复拼接 `data:image/...` */
function normalizeSafeCaptchaImageSrc(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  return SAFE_DATA_IMAGE_PREFIX_REGEX.test(trimmed) ? trimmed : null;
}

function createLeadValidationSchema(
  messages: Readonly<PortalUiMessages>,
  captchaRequired: boolean,
) {
  const errName = translatePortal(
    messages,
    'portal.contact.errNameRequired',
    '请输入联系人姓名（不超过 64 个字符）',
  );
  const errCompany = translatePortal(
    messages,
    'portal.contact.errCompanyRequired',
    '请输入企业或组织名称（不超过 128 个字符）',
  );
  const errContactRequired = translatePortal(
    messages,
    'portal.contact.errContactRequired',
    '请至少填写联系电话或企业邮箱中的一项',
  );
  const errPhone = translatePortal(
    messages,
    'portal.contact.errPhoneInvalid',
    '联系电话格式不正确（支持 7~20 位国内号或国际 E.164 格式）',
  );
  const errEmail = translatePortal(
    messages,
    'portal.contact.errEmailInvalid',
    '请输入有效的企业邮箱地址（如 name@company.com）',
  );
  const errReqLong = translatePortal(
    messages,
    'portal.contact.errRequirementTooLong',
    '业务需求简述不能超过 2000 个字符',
  );
  const errCaptcha = translatePortal(
    messages,
    'portal.contact.errCaptchaRequired',
    '请输入图形验证码',
  );

  return z
    .object({
      leadType: z.enum(['DEMO', 'LICENSE', 'CUSTOM', 'OTHER']),
      productSlug: z.string().max(128),
      contactName: z.string().trim().min(1, errName).max(64, errName),
      companyName: z.string().trim().min(1, errCompany).max(128, errCompany),
      phone: z.string().max(32, errPhone),
      email: z.string().max(128, errEmail),
      requirement: z.string().max(2000, errReqLong),
      websiteTrap: z.string().max(255),
      captchaCode: z.string().max(32),
    })
    .superRefine((values, ctx) => {
      const compactPhone = values.phone.trim().replace(/\s+/g, '');
      const cleanEmail = values.email.trim().toLowerCase();

      if (!compactPhone && !cleanEmail) {
        ctx.addIssue({
          code: 'custom',
          path: ['phone'],
          message: errContactRequired,
        });
      }

      if (compactPhone && !LEAD_PHONE_REGEX.test(compactPhone)) {
        ctx.addIssue({
          code: 'custom',
          path: ['phone'],
          message: errPhone,
        });
      }

      if (cleanEmail && !LEAD_EMAIL_REGEX.test(cleanEmail)) {
        ctx.addIssue({
          code: 'custom',
          path: ['email'],
          message: errEmail,
        });
      }

      if (captchaRequired && values.captchaCode.trim().length === 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['captchaCode'],
          message: errCaptcha,
        });
      }
    });
}

export function headers(args: HeadersArgs): Headers {
  const merged = mergePortalRouteHeaders(args);
  // 留资页强制禁止公共缓存
  merged.set('Cache-Control', PORTAL_PRIVATE_NO_STORE);
  return merged;
}

export function meta({ matches }: Route.MetaArgs) {
  const layout = extractPortalLayoutMatch(matches);
  const bootstrap = layout?.bootstrap;
  const canonicalOrigin = layout?.canonicalOrigin;
  const defaultLocale = bootstrap?.defaultLocale || 'zh-CN';
  const currentLocale = bootstrap?.currentLocale || layout?.scope.locale || defaultLocale;
  const messages = layout?.messages ?? getBuiltinPortalMessages(currentLocale);

  const pageTitle = translatePortal(messages, 'portal.contact.title', '商务咨询与预约演示');
  const description = translatePortal(
    messages,
    'portal.contact.subtitle',
    '填写您的业务场景与联系方式，我们的解决方案架构师将尽快与您对接。',
  );
  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const homePath = buildCanonicalLocalizedPath('/', currentLocale, defaultLocale);
  const contactPath = buildCanonicalLocalizedPath('/contact', currentLocale, defaultLocale);
  const contactUrl = buildCanonicalAbsoluteUrl(canonicalOrigin, contactPath);

  const jsonLd: PortalJsonLdNode[] = [
    buildContactPageJsonLd({
      name: pageTitle,
      description,
      url: contactUrl,
      inLanguage: currentLocale,
    }),
  ];
  const breadcrumb = buildBreadcrumbJsonLd(
    [
      { name: homeLabel, path: homePath },
      { name: pageTitle, path: contactPath },
    ],
    canonicalOrigin,
  );
  if (breadcrumb) {
    jsonLd.push(breadcrumb);
  }

  return buildPortalMeta({
    bootstrap,
    scope: layout?.scope,
    canonicalOrigin,
    previewMode: layout?.previewMode,
    innerPath: '/contact',
    pageTitle,
    description,
    jsonLd,
  });
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { url, client } = createPortalRouteClient({
    request,
    routeParams: params,
    context,
  });

  const prefillLeadType = normalizeLeadType(url.searchParams.get('type'));
  const prefillProductSlug = url.searchParams.get('product')?.trim().slice(0, 128) || '';
  const utmSource = url.searchParams.get('utm_source')?.trim().slice(0, 64) || '';
  const utmMedium = url.searchParams.get('utm_medium')?.trim().slice(0, 64) || '';
  const utmCampaign = url.searchParams.get('utm_campaign')?.trim().slice(0, 64) || '';

  // 严禁在 SSR 阶段预拉 /portal/captcha；仅可选拉取产品列表供下拉选择，失败静默降级为空列表
  let products: ContactProductOption[];
  try {
    const productPage = await client.pageEntries({
      entryType: 'PRODUCT',
      current: 1,
      size: 50,
    });
    products = productPage.records.map((item) => ({
      slug: item.slug,
      title: item.title,
    }));
  } catch {
    products = [];
  }

  return data<ContactLoaderData>(
    {
      products,
      prefillLeadType,
      prefillProductSlug,
      utmSource,
      utmMedium,
      utmCampaign,
    },
    {
      headers: {
        'Cache-Control': PORTAL_PRIVATE_NO_STORE,
      },
    },
  );
}

export default function ContactRoute({ loaderData }: Route.ComponentProps) {
  const location = useLocation();
  const { layout, scope, defaultLocale, currentLocale, messages } = usePortalLayoutContext();
  const bootstrap = layout?.bootstrap;

  const [leadClosed, setLeadClosed] = useState<boolean>(
    () => bootstrap?.leadEnabled === false,
  );
  const captchaEnabled = !leadClosed && bootstrap?.leadCaptchaEnabled !== false;

  const [captcha, setCaptcha] = useState<PortalCaptchaVO | null>(null);
  const [captchaLoading, setCaptchaLoading] = useState(false);
  const [captchaError, setCaptchaError] = useState<string | null>(null);
  const [submitBanner, setSubmitBanner] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(0);
  const [receipt, setReceipt] = useState<PortalLeadSubmitVO | null>(null);

  const schema = useMemo(
    () => createLeadValidationSchema(messages, captchaEnabled),
    [messages, captchaEnabled],
  );

  const {
    control,
    register,
    handleSubmit,
    setValue,
    setError,
    setFocus,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<LeadFormValues>({
    resolver: zodResolver(schema),
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: {
      leadType: loaderData.prefillLeadType,
      productSlug: loaderData.prefillProductSlug,
      contactName: '',
      companyName: '',
      phone: '',
      email: '',
      requirement: '',
      websiteTrap: '',
      captchaCode: '',
    },
  });

  // 客户端按需懒拉图形验证码（SSR 绝不触发，严格在异步回调中更新状态避免 effect 内同步 setState）
  const loadCaptcha = useCallback(async (signal?: AbortSignal) => {
    if (!captchaEnabled) {
      return;
    }
    setCaptchaLoading(true);
    setCaptchaError(null);
    try {
      const next = await fetchPortalCaptcha({
        siteCode: scope.siteCode,
        locale: currentLocale,
        signal,
      });
      if (signal?.aborted) {
        return;
      }
      setCaptcha(next);
    } catch (err) {
      if (signal?.aborted) {
        return;
      }
      if (err instanceof PortalApiError && err.code === EXT_PORTAL_ERROR_CODES.LEAD_DISABLED) {
        setLeadClosed(true);
        return;
      }
      setCaptcha(null);
      setCaptchaError(
        err instanceof PortalApiError
          ? err.message
          : translatePortal(messages, 'portal.contact.captchaError', '验证码加载失败，请点击重试'),
      );
    } finally {
      if (!signal?.aborted) {
        setCaptchaLoading(false);
      }
    }
  }, [captchaEnabled, currentLocale, messages, scope.siteCode]);

  useEffect(() => {
    if (!captchaEnabled || receipt) {
      return;
    }
    const controller = new AbortController();
    fetchPortalCaptcha({
      siteCode: scope.siteCode,
      locale: currentLocale,
      signal: controller.signal,
    })
      .then((next) => {
        if (!controller.signal.aborted) {
          setCaptcha(next);
          setCaptchaError(null);
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        if (err instanceof PortalApiError && err.code === EXT_PORTAL_ERROR_CODES.LEAD_DISABLED) {
          setLeadClosed(true);
          return;
        }
        setCaptcha(null);
        setCaptchaError(
          err instanceof PortalApiError
            ? err.message
            : translatePortal(messages, 'portal.contact.captchaError', '验证码加载失败，请点击重试'),
        );
      });
    return () => {
      controller.abort();
    };
  }, [captchaEnabled, currentLocale, messages, receipt, scope.siteCode]);

  // 限流倒计时器
  useEffect(() => {
    if (cooldownSeconds <= 0) {
      return;
    }
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  const safeCaptchaSrc = normalizeSafeCaptchaImageSrc(captcha?.imageBase64);

  const productOptions = useMemo(() => {
    const list = [...loaderData.products];
    if (
      loaderData.prefillProductSlug &&
      !list.some((item) => item.slug.toLowerCase() === loaderData.prefillProductSlug.toLowerCase())
    ) {
      list.unshift({
        slug: loaderData.prefillProductSlug,
        title: loaderData.prefillProductSlug,
      });
    }
    return list;
  }, [loaderData.prefillProductSlug, loaderData.products]);

  const leadTypeOptions = useMemo(
    () => [
      {
        value: 'DEMO' as PortalLeadType,
        label: translatePortal(messages, 'portal.contact.leadTypeDemo', '预约产品演示'),
      },
      {
        value: 'LICENSE' as PortalLeadType,
        label: translatePortal(messages, 'portal.contact.leadTypeLicense', '商业授权与报价'),
      },
      {
        value: 'CUSTOM' as PortalLeadType,
        label: translatePortal(messages, 'portal.contact.leadTypeCustom', '私有化与定制咨询'),
      },
      {
        value: 'OTHER' as PortalLeadType,
        label: translatePortal(messages, 'portal.contact.leadTypeOther', '其他合作咨询'),
      },
    ],
    [messages],
  );

  const productSelectItems = useMemo(() => {
    const placeholderLabel = translatePortal(
      messages,
      'portal.contact.productPlaceholder',
      '暂不指定 / 通用方案咨询',
    );
    return [
      { value: '__NONE__', label: placeholderLabel },
      ...productOptions.map((item) => ({ value: item.slug, label: item.title })),
    ];
  }, [messages, productOptions]);

  const onValidSubmit = async (values: LeadFormValues) => {
    if (cooldownSeconds > 0) {
      return;
    }
    setSubmitBanner(null);

    const compactPhone = values.phone.trim().replace(/\s+/g, '');
    const cleanEmail = values.email.trim().toLowerCase();

    try {
      const result = await submitPortalLead(
        {
          leadType: values.leadType,
          productSlug: values.productSlug.trim() || null,
          contactName: values.contactName.trim(),
          companyName: values.companyName.trim(),
          phone: compactPhone || null,
          email: cleanEmail || null,
          requirement: values.requirement.trim() || null,
          sourcePage: `${location.pathname}${location.search}`.slice(0, 255),
          sourceLocale: currentLocale,
          utmSource: loaderData.utmSource || null,
          utmMedium: loaderData.utmMedium || null,
          utmCampaign: loaderData.utmCampaign || null,
          websiteTrap: values.websiteTrap || null,
          captchaKey: captchaEnabled ? (captcha?.captchaKey ?? null) : null,
          captchaCode: captchaEnabled ? values.captchaCode.trim() : null,
        },
        {
          siteCode: scope.siteCode,
          locale: currentLocale,
        },
      );
      setReceipt(result);
    } catch (err) {
      if (err instanceof PortalApiError) {
        // 131012：图形验证码错误或过期 -> 清空输入、聚焦验证码并自动刷新新图
        if (err.code === EXT_PORTAL_ERROR_CODES.LEAD_CAPTCHA_INVALID) {
          setValue('captchaCode', '');
          setError('captchaCode', { type: 'server', message: err.message });
          setSubmitBanner(err.message);
          setFocus('captchaCode');
          void loadCaptcha();
          return;
        }

        // 131013：站点已关闭线上留资 -> 切换关闭态面板
        if (err.code === EXT_PORTAL_ERROR_CODES.LEAD_DISABLED) {
          setLeadClosed(true);
          return;
        }

        // 131014：联系方式缺失或格式不合规 -> 高亮手机号与邮箱字段
        if (err.code === EXT_PORTAL_ERROR_CODES.LEAD_CONTACT_REQUIRED) {
          setError('phone', { type: 'server', message: err.message });
          setSubmitBanner(err.message);
          setFocus('phone');
          return;
        }

        // 131015 或双形态 429（网关 HTTP 429 与应用层 HTTP 200 + Result.code=429）-> 启动 Retry-After 倒计时
        if (
          err.code === EXT_PORTAL_ERROR_CODES.LEAD_CONTACT_RATE_LIMITED ||
          err.code === 429 ||
          err.httpStatus === 429
        ) {
          const waitSec = err.retryAfterSeconds ?? 60;
          setCooldownSeconds(waitSec);
          setSubmitBanner(err.message);
          return;
        }

        // 40003：@Idempotent 10 秒防重提交
        if (err.code === EXT_PORTAL_ERROR_CODES.IDEMPOTENT_DUPLICATE) {
          setSubmitBanner(
            translatePortal(
              messages,
              'portal.contact.errIdempotent',
              '提交正在处理中，请稍候片刻后再试（10 秒防重保护）',
            ),
          );
          return;
        }

        // 413：超过 Scoped Portal Proxy 64KB 载荷上限
        if (err.code === 413 || err.httpStatus === 413) {
          setSubmitBanner(
            translatePortal(
              messages,
              'portal.contact.errPayloadTooLarge',
              '提交内容超过 64KB 安全上限，请精简需求说明后重试',
            ),
          );
          return;
        }

        setSubmitBanner(err.message);
        return;
      }

      setSubmitBanner(
        translatePortal(messages, 'portal.error.unavailableDesc', '服务暂时不可用，请稍后重试。'),
      );
    }
  };

  const handleStartNewLead = () => {
    setReceipt(null);
    setSubmitBanner(null);
    setCooldownSeconds(0);
    reset({
      leadType: loaderData.prefillLeadType,
      productSlug: loaderData.prefillProductSlug,
      contactName: '',
      companyName: '',
      phone: '',
      email: '',
      requirement: '',
      websiteTrap: '',
      captchaCode: '',
    });
  };

  const homeLabel = translatePortal(messages, 'portal.nav.home', '首页');
  const title = translatePortal(messages, 'portal.contact.title', '商务咨询与预约演示');
  const subtitle = translatePortal(
    messages,
    'portal.contact.subtitle',
    '填写您的业务场景与联系方式，我们的解决方案架构师将尽快与您对接。',
  );
  const directTitle = translatePortal(messages, 'portal.contact.directTitle', '企业直连方式');
  const privacyTitle = translatePortal(messages, 'portal.contact.privacyTitle', '数据与隐私保护');
  const privacyDesc = translatePortal(
    messages,
    'portal.contact.privacyDesc',
    '您提交的手机号与企业邮箱在服务端经确定性加密存储，仅用于本次业务咨询对接。',
  );
  const disabledTitle = translatePortal(messages, 'portal.contact.disabledTitle', '当前暂未开放线上留资');
  const disabledDesc = translatePortal(
    messages,
    'portal.contact.disabledDesc',
    '该站点已暂时关闭在线咨询表单提交，请通过左侧或页脚提供的企业直连方式联系我们。',
  );
  const ratePrefix = translatePortal(messages, 'portal.contact.errRateLimitPrefix', '提交过于频繁，请');
  const rateSuffix = translatePortal(messages, 'portal.contact.errRateLimitSuffix', '秒后再试');

  const inputBaseClass =
    'portal-field-input w-full rounded-lg border border-portal-border-strong bg-portal-surface px-3.5 py-2 text-sm text-portal-text-primary placeholder:text-portal-text-muted transition-colors';

  return (
    <div data-portal-channel="contact">
      <PortalBreadcrumbs
        items={[
          { label: homeLabel, href: portalHref(scope, '/', { defaultLocale }) },
          { label: title },
        ]}
      />

      <header className="mb-8 border-b border-portal-border pb-6">
        <h1 className="text-3xl font-bold tracking-tight text-portal-text-primary sm:text-4xl">
          {title}
        </h1>
        <p className="mt-2.5 max-w-2xl text-sm leading-6 text-portal-text-secondary sm:text-base">
          {subtitle}
        </p>
      </header>

      <div className="grid gap-8 lg:grid-cols-12">
        {/* 左栏：企业直连方式与隐私安全承诺 */}
        <aside className="space-y-5 lg:col-span-4">
          <div className="rounded-xl border border-portal-border bg-portal-surface p-6">
            <h2 className="text-base font-semibold text-portal-text-primary">{directTitle}</h2>
            <ul className="mt-4 space-y-3 text-sm text-portal-text-secondary">
              {bootstrap?.contactEmail ? (
                <li className="flex items-start gap-2.5">
                  <Mail aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-portal-primary" />
                  <a
                    href={`mailto:${bootstrap.contactEmail}`}
                    className="break-all hover:text-portal-primary"
                  >
                    {bootstrap.contactEmail}
                  </a>
                </li>
              ) : null}
              {bootstrap?.contactPhone ? (
                <li className="flex items-start gap-2.5">
                  <Phone aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-portal-primary" />
                  <a href={`tel:${bootstrap.contactPhone}`} className="font-mono hover:text-portal-primary">
                    {bootstrap.contactPhone}
                  </a>
                </li>
              ) : null}
              {bootstrap?.contactAddress ? (
                <li className="flex items-start gap-2.5">
                  <MapPin aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-portal-primary" />
                  <span>{bootstrap.contactAddress}</span>
                </li>
              ) : null}
            </ul>
          </div>

          <div className="rounded-xl border border-portal-border bg-portal-canvas p-6">
            <div className="flex items-center gap-2 text-sm font-semibold text-portal-text-primary">
              <ShieldCheck aria-hidden="true" className="h-4 w-4 text-portal-primary" />
              <span>{privacyTitle}</span>
            </div>
            <p className="mt-2 text-xs leading-6 text-portal-text-secondary">{privacyDesc}</p>
          </div>
        </aside>

        {/* 右栏：关闭态 / 成功回执 / 五层防刷留资表单 */}
        <section className="lg:col-span-8">
          {leadClosed ? (
            <div
              data-portal-lead-disabled="true"
              className="rounded-2xl border border-portal-border bg-portal-surface p-8 text-center"
            >
              <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-xl bg-portal-warning-soft text-portal-warning">
                <AlertCircle aria-hidden="true" className="h-6 w-6" />
              </div>
              <h2 className="mt-4 text-xl font-semibold text-portal-text-primary">
                {disabledTitle}
              </h2>
              <p className="mx-auto mt-2.5 max-w-md text-sm leading-6 text-portal-text-secondary">
                {disabledDesc}
              </p>
            </div>
          ) : receipt ? (
            <div
              role="status"
              aria-live="polite"
              data-portal-lead-receipt="true"
              className="rounded-2xl border border-portal-border bg-portal-surface p-8"
            >
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-portal-success-soft text-portal-success">
                <CheckCircle2 aria-hidden="true" className="h-6 w-6" />
              </div>
              <h2 className="mt-4 text-2xl font-bold text-portal-text-primary">
                {translatePortal(messages, 'portal.contact.receiptTitle', '咨询申请已受理')}
              </h2>
              <p className="mt-2 text-sm leading-6 text-portal-text-secondary">
                {translatePortal(
                  messages,
                  'portal.contact.receiptDesc',
                  '我们已收到您的业务需求，专属解决方案顾问将在 1 个工作日内联系您。',
                )}
              </p>

              <dl className="mt-6 grid gap-4 rounded-xl border border-portal-border bg-portal-canvas p-5 sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-portal-text-muted">
                    {translatePortal(messages, 'portal.contact.receiptLeadId', '咨询流水号')}
                  </dt>
                  <dd
                    data-portal-receipt-id="true"
                    className="mt-1 font-mono text-base font-bold tabular-nums text-portal-primary"
                  >
                    {receipt.leadId}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-portal-text-muted">
                    {translatePortal(messages, 'portal.contact.receiptCreatedAt', '受理时间')}
                  </dt>
                  <dd className="mt-1 font-mono text-sm text-portal-text-primary">
                    {receipt.createdAt}
                  </dd>
                </div>
              </dl>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleStartNewLead}
                  className="rounded-lg bg-portal-primary px-5 py-2.5 text-sm font-medium text-portal-primary-ink transition-colors hover:bg-portal-primary-hover"
                >
                  {translatePortal(messages, 'portal.contact.receiptNewAction', '继续提交新咨询')}
                </button>
                <Link
                  to={portalHref(scope, '/', { defaultLocale })}
                  className="rounded-lg border border-portal-border-strong bg-portal-surface px-5 py-2.5 text-sm font-medium text-portal-text-primary transition-colors hover:bg-portal-hover"
                >
                  {translatePortal(messages, 'portal.action.backHome', '返回首页')}
                </Link>
              </div>
            </div>
          ) : (
            <form
              noValidate
              data-portal-lead-form="true"
              onSubmit={handleSubmit(onValidSubmit)}
              className="space-y-5 rounded-2xl border border-portal-border bg-portal-surface p-6 sm:p-8"
            >
              {/* 全局服务端错误与限流倒计时实时播报区 */}
              <div aria-live="polite">
                {cooldownSeconds > 0 ? (
                  <div
                    role="alert"
                    data-portal-lead-cooldown="true"
                    className="flex items-start gap-2.5 rounded-lg border border-portal-danger/30 bg-portal-danger-soft px-4 py-3 text-sm text-portal-danger"
                  >
                    <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      {ratePrefix} <strong className="font-mono tabular-nums">{cooldownSeconds}</strong>{' '}
                      {rateSuffix}
                    </span>
                  </div>
                ) : submitBanner ? (
                  <div
                    role="alert"
                    data-portal-lead-error="true"
                    className="flex items-start gap-2.5 rounded-lg border border-portal-danger/30 bg-portal-danger-soft px-4 py-3 text-sm text-portal-danger"
                  >
                    <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{submitBanner}</span>
                  </div>
                ) : null}
              </div>

              {/* 咨询类型与意向产品（基于 @base-ui/react/select 实现跨浏览器一致的品牌化下拉与键盘无障碍） */}
              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="lead-type"
                    className="block text-sm font-semibold text-portal-text-primary"
                  >
                    {translatePortal(messages, 'portal.contact.leadTypeLabel', '咨询类型')}
                  </label>
                  <Controller
                    name="leadType"
                    control={control}
                    render={({ field }) => (
                      <Select.Root
                        value={field.value}
                        onValueChange={(nextValue) => {
                          if (typeof nextValue === 'string') {
                            field.onChange(nextValue as PortalLeadType);
                          }
                        }}
                        items={leadTypeOptions}
                      >
                        <Select.Trigger
                          id="lead-type"
                          name={field.name}
                          onBlur={field.onBlur}
                          aria-invalid={errors.leadType ? 'true' : 'false'}
                          className={`${inputBaseClass} mt-1.5 flex items-center justify-between gap-2 text-left data-[popup-open]:border-portal-primary data-[popup-open]:ring-2 data-[popup-open]:ring-portal-primary/20`}
                        >
                          <Select.Value className="truncate" />
                          <Select.Icon className="shrink-0 text-portal-text-muted transition-transform duration-150 data-[popup-open]:rotate-180">
                            <ChevronDown aria-hidden="true" className="h-4 w-4" />
                          </Select.Icon>
                        </Select.Trigger>
                        <Select.Portal>
                          <Select.Positioner
                            sideOffset={6}
                            align="start"
                            alignItemWithTrigger={false}
                            className="z-50"
                          >
                            <Select.Popup className="w-[var(--anchor-width)] rounded-lg border border-portal-border bg-portal-elevated p-1 shadow-lg outline-none">
                              <Select.List className="max-h-64 overflow-y-auto">
                                {leadTypeOptions.map((option) => (
                                  <Select.Item
                                    key={option.value}
                                    value={option.value}
                                    className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-3 py-2 text-sm text-portal-text-regular outline-none transition-colors data-[highlighted]:bg-portal-subtle data-[highlighted]:text-portal-text-primary data-[selected]:font-semibold data-[selected]:text-portal-primary"
                                  >
                                    <Select.ItemText>{option.label}</Select.ItemText>
                                    <Select.ItemIndicator className="shrink-0 text-portal-primary">
                                      <Check aria-hidden="true" className="h-4 w-4" />
                                    </Select.ItemIndicator>
                                  </Select.Item>
                                ))}
                              </Select.List>
                            </Select.Popup>
                          </Select.Positioner>
                        </Select.Portal>
                      </Select.Root>
                    )}
                  />
                </div>

                <div>
                  <label
                    htmlFor="lead-product"
                    className="block text-sm font-semibold text-portal-text-primary"
                  >
                    {translatePortal(messages, 'portal.contact.productLabel', '意向产品（可选）')}
                  </label>
                  <Controller
                    name="productSlug"
                    control={control}
                    render={({ field }) => (
                      <Select.Root
                        value={field.value || '__NONE__'}
                        onValueChange={(nextValue) => {
                          field.onChange(
                            !nextValue || nextValue === '__NONE__' ? '' : String(nextValue),
                          );
                        }}
                        items={productSelectItems}
                      >
                        <Select.Trigger
                          id="lead-product"
                          name={field.name}
                          onBlur={field.onBlur}
                          aria-invalid={errors.productSlug ? 'true' : 'false'}
                          className={`${inputBaseClass} mt-1.5 flex items-center justify-between gap-2 text-left data-[popup-open]:border-portal-primary data-[popup-open]:ring-2 data-[popup-open]:ring-portal-primary/20`}
                        >
                          <Select.Value className="truncate" />
                          <Select.Icon className="shrink-0 text-portal-text-muted transition-transform duration-150 data-[popup-open]:rotate-180">
                            <ChevronDown aria-hidden="true" className="h-4 w-4" />
                          </Select.Icon>
                        </Select.Trigger>
                        <Select.Portal>
                          <Select.Positioner
                            sideOffset={6}
                            align="start"
                            alignItemWithTrigger={false}
                            className="z-50"
                          >
                            <Select.Popup className="w-[var(--anchor-width)] rounded-lg border border-portal-border bg-portal-elevated p-1 shadow-lg outline-none">
                              <Select.List className="max-h-64 overflow-y-auto">
                                {productSelectItems.map((option) => (
                                  <Select.Item
                                    key={option.value}
                                    value={option.value}
                                    className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-3 py-2 text-sm text-portal-text-regular outline-none transition-colors data-[highlighted]:bg-portal-subtle data-[highlighted]:text-portal-text-primary data-[selected]:font-semibold data-[selected]:text-portal-primary"
                                  >
                                    <Select.ItemText>{option.label}</Select.ItemText>
                                    <Select.ItemIndicator className="shrink-0 text-portal-primary">
                                      <Check aria-hidden="true" className="h-4 w-4" />
                                    </Select.ItemIndicator>
                                  </Select.Item>
                                ))}
                              </Select.List>
                            </Select.Popup>
                          </Select.Positioner>
                        </Select.Portal>
                      </Select.Root>
                    )}
                  />
                </div>
              </div>

              {/* 联系人与企业名（提示置顶于输入框上方，符合 Modern Web Guidance 无障碍表单指引） */}
              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="lead-name"
                    className="block text-sm font-semibold text-portal-text-primary"
                  >
                    {translatePortal(messages, 'portal.contact.nameLabel', '联系人姓名')} *
                  </label>
                  <p id="lead-name-hint" className="mt-1 text-xs text-portal-text-muted">
                    {translatePortal(messages, 'portal.contact.nameHint', '请输入您的真实称呼，便于顾问回访')}
                  </p>
                  <input
                    id="lead-name"
                    type="text"
                    autoComplete="name"
                    maxLength={64}
                    aria-invalid={errors.contactName ? 'true' : 'false'}
                    aria-describedby={
                      errors.contactName ? 'lead-name-hint lead-name-error' : 'lead-name-hint'
                    }
                    className={`${inputBaseClass} mt-1.5`}
                    {...register('contactName')}
                  />
                  {errors.contactName ? (
                    <p id="lead-name-error" className="mt-1.5 text-xs font-medium text-portal-danger">
                      {errors.contactName.message}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label
                    htmlFor="lead-company"
                    className="block text-sm font-semibold text-portal-text-primary"
                  >
                    {translatePortal(messages, 'portal.contact.companyLabel', '企业或组织名称')} *
                  </label>
                  <p id="lead-company-hint" className="mt-1 text-xs text-portal-text-muted">
                    {translatePortal(messages, 'portal.contact.companyHint', '请输入公司全称或所属团队名称')}
                  </p>
                  <input
                    id="lead-company"
                    type="text"
                    autoComplete="organization"
                    maxLength={128}
                    aria-invalid={errors.companyName ? 'true' : 'false'}
                    aria-describedby={
                      errors.companyName
                        ? 'lead-company-hint lead-company-error'
                        : 'lead-company-hint'
                    }
                    className={`${inputBaseClass} mt-1.5`}
                    {...register('companyName')}
                  />
                  {errors.companyName ? (
                    <p
                      id="lead-company-error"
                      className="mt-1.5 text-xs font-medium text-portal-danger"
                    >
                      {errors.companyName.message}
                    </p>
                  ) : null}
                </div>
              </div>

              {/* 联系电话与企业邮箱（至少填写一项） */}
              <div>
                <p id="lead-contact-hint" className="mb-3 text-xs text-portal-text-secondary">
                  {translatePortal(
                    messages,
                    'portal.contact.contactHint',
                    '手机号与企业邮箱至少填写一项，支持国际 E.164 手机号（如 +86-13800138000）',
                  )}
                </p>
                <div className="grid gap-5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="lead-phone"
                      className="block text-sm font-semibold text-portal-text-primary"
                    >
                      {translatePortal(messages, 'portal.contact.phoneLabel', '联系电话')}
                    </label>
                    <input
                      id="lead-phone"
                      type="tel"
                      autoComplete="tel"
                      maxLength={32}
                      placeholder="+86-13800138000"
                      aria-invalid={errors.phone ? 'true' : 'false'}
                      aria-describedby={
                        errors.phone ? 'lead-contact-hint lead-phone-error' : 'lead-contact-hint'
                      }
                      className={`${inputBaseClass} mt-1.5`}
                      {...register('phone')}
                    />
                    {errors.phone ? (
                      <p
                        id="lead-phone-error"
                        className="mt-1.5 text-xs font-medium text-portal-danger"
                      >
                        {errors.phone.message}
                      </p>
                    ) : null}
                  </div>

                  <div>
                    <label
                      htmlFor="lead-email"
                      className="block text-sm font-semibold text-portal-text-primary"
                    >
                      {translatePortal(messages, 'portal.contact.emailLabel', '企业邮箱')}
                    </label>
                    <input
                      id="lead-email"
                      type="email"
                      autoComplete="email"
                      maxLength={128}
                      placeholder="name@company.com"
                      aria-invalid={errors.email ? 'true' : 'false'}
                      aria-describedby={
                        errors.email ? 'lead-contact-hint lead-email-error' : 'lead-contact-hint'
                      }
                      className={`${inputBaseClass} mt-1.5`}
                      {...register('email')}
                    />
                    {errors.email ? (
                      <p
                        id="lead-email-error"
                        className="mt-1.5 text-xs font-medium text-portal-danger"
                      >
                        {errors.email.message}
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* 需求简述 */}
              <div>
                <label
                  htmlFor="lead-requirement"
                  className="block text-sm font-semibold text-portal-text-primary"
                >
                  {translatePortal(messages, 'portal.contact.requirementLabel', '业务需求简述（可选）')}
                </label>
                <p id="lead-requirement-hint" className="mt-1 text-xs text-portal-text-muted">
                  {translatePortal(
                    messages,
                    'portal.contact.requirementHint',
                    '可简述部署形态、并发规模或预期上线周期（2000 字以内）',
                  )}
                </p>
                <textarea
                  id="lead-requirement"
                  rows={4}
                  maxLength={2000}
                  aria-invalid={errors.requirement ? 'true' : 'false'}
                  aria-describedby={
                    errors.requirement
                      ? 'lead-requirement-hint lead-requirement-error'
                      : 'lead-requirement-hint'
                  }
                  className={`${inputBaseClass} mt-1.5 resize-y`}
                  {...register('requirement')}
                />
                {errors.requirement ? (
                  <p
                    id="lead-requirement-error"
                    className="mt-1.5 text-xs font-medium text-portal-danger"
                  >
                    {errors.requirement.message}
                  </p>
                ) : null}
              </div>

              {/* 语义隐藏蜜罐字段（防自动化机器灌水，正常用户与辅助技术完全不可见） */}
              <div
                aria-hidden="true"
                className="pointer-events-none fixed -left-[9999px] h-0 w-0 overflow-hidden opacity-0"
              >
                <label htmlFor="lead-website-trap">Website</label>
                <input
                  id="lead-website-trap"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  data-portal-honeypot="true"
                  {...register('websiteTrap')}
                />
              </div>

              {/* 客户端按需懒拉场景隔离图形验证码 */}
              {captchaEnabled ? (
                <div>
                  <label
                    htmlFor="lead-captcha"
                    className="block text-sm font-semibold text-portal-text-primary"
                  >
                    {translatePortal(messages, 'portal.contact.captchaLabel', '图形验证码')} *
                  </label>
                  <p id="lead-captcha-hint" className="mt-1 text-xs text-portal-text-muted">
                    {translatePortal(
                      messages,
                      'portal.contact.captchaHint',
                      '请输入右侧图形中的字符，点击图片可刷新',
                    )}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <input
                      id="lead-captcha"
                      type="text"
                      autoComplete="off"
                      maxLength={32}
                      aria-invalid={errors.captchaCode ? 'true' : 'false'}
                      aria-describedby={
                        errors.captchaCode
                          ? 'lead-captcha-hint lead-captcha-error'
                          : 'lead-captcha-hint'
                      }
                      className={`${inputBaseClass} max-w-[180px] font-mono uppercase`}
                      {...register('captchaCode')}
                    />

                    <button
                      type="button"
                      onClick={() => void loadCaptcha()}
                      disabled={captchaLoading}
                      aria-label={translatePortal(
                        messages,
                        'portal.contact.captchaRefresh',
                        '换一张',
                      )}
                      data-portal-captcha-img-btn="true"
                      className="inline-flex h-10 min-w-[124px] items-center justify-center overflow-hidden rounded-lg border border-portal-border-strong bg-portal-canvas px-2 text-xs text-portal-text-muted transition-colors hover:border-portal-primary"
                    >
                      {captchaError ? (
                        <span className="text-portal-danger">{captchaError}</span>
                      ) : safeCaptchaSrc && !captchaLoading ? (
                        <img
                          src={safeCaptchaSrc}
                          alt={translatePortal(messages, 'portal.contact.captchaLabel', '图形验证码')}
                          data-portal-captcha-img="true"
                          className="h-9 w-auto object-contain"
                        />
                      ) : (
                        <span>
                          {translatePortal(messages, 'portal.contact.captchaLoading', '加载验证码…')}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => void loadCaptcha()}
                      disabled={captchaLoading}
                      className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-portal-border bg-portal-surface px-3 text-xs font-medium text-portal-text-secondary transition-colors hover:border-portal-border-strong hover:text-portal-text-primary disabled:opacity-60"
                    >
                      <RefreshCw
                        aria-hidden="true"
                        className={`h-3.5 w-3.5 ${captchaLoading ? 'animate-spin' : ''}`}
                      />
                      <span>
                        {translatePortal(messages, 'portal.contact.captchaRefresh', '换一张')}
                      </span>
                    </button>
                  </div>
                  {errors.captchaCode ? (
                    <p
                      id="lead-captcha-error"
                      className="mt-1.5 text-xs font-medium text-portal-danger"
                    >
                      {errors.captchaCode.message}
                    </p>
                  ) : null}
                </div>
              ) : null}

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={isSubmitting || cooldownSeconds > 0}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-portal-primary px-6 text-sm font-medium text-portal-primary-ink shadow-xs transition-colors hover:bg-portal-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSubmitting ? (
                    <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                  ) : null}
                  <span>
                    {isSubmitting
                      ? translatePortal(messages, 'portal.contact.submitting', '提交中…')
                      : translatePortal(messages, 'portal.contact.submitAction', '提交咨询申请')}
                  </span>
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
