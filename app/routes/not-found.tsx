import { data, type HeadersArgs } from 'react-router';
import type { PortalErrorPayload } from '~/components/PortalErrorPages';

/**
 * 4 态作用域内共享兜底缺页路由（*）：
 * 仅在父级 portal-layout 已验证站点有效后命中，抛出 404 + private, no-store + noindex，
 * 交由 portal-layout ErrorBoundary 套用当前站点 Runtime Site Brand 页壳渲染。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export function headers({ errorHeaders, loaderHeaders }: HeadersArgs): Headers {
  if (errorHeaders && Array.from(errorHeaders.keys()).length > 0) {
    return errorHeaders;
  }
  return loaderHeaders;
}

export function loader(): never {
  throw data<PortalErrorPayload>(
    {
      kind: 'site-404',
      code: 404,
      neutral: false,
      message: '页面不存在或已下线',
    },
    {
      status: 404,
      headers: {
        'Cache-Control': 'private, no-store',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    },
  );
}

export default function PortalNotFoundRoute() {
  return null;
}
