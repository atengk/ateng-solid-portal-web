import { Menu } from '@base-ui/react/menu';
import { clsx } from 'clsx';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import type { PortalColorMode } from '~/api/types';
import { translatePortal, type PortalUiMessages } from '~/lib/i18n';
import { persistColorMode, readStoredColorMode, subscribeColorMode } from '~/lib/theme';

/**
 * 门户三态主题切换器（跟随系统 / 浅色模式 / 深色模式）：
 * - 基于 React 19 useSyncExternalStore 实现零水合告警：服务端快照恒返回站点 defaultColorMode，
 *   客户端同步读取 localStorage 并响应同页与跨标签页 storage 变更；
 * - 切换时同步更新 <meta name="color-scheme">、html[data-theme] 与 localStorage，切回 system 时清除存储键。
 *
 * @author Ateng
 * @since 2027-01-01
 */

export interface ThemeSwitcherProps {
  /** 站点服务端默认色彩模式 */
  readonly defaultColorMode: PortalColorMode;
  /** 国际化 UI 词条 */
  readonly messages: Readonly<PortalUiMessages>;
  /** menu（桌面顶栏下拉）或 segmented（移动抽屉内三段式单选） */
  readonly variant?: 'menu' | 'segmented';
  /** 附加样式类 */
  readonly className?: string;
}

interface ThemeOption {
  readonly value: PortalColorMode;
  readonly labelKey: string;
  readonly fallbackLabel: string;
}

const THEME_OPTIONS: readonly ThemeOption[] = [
  { value: 'system', labelKey: 'portal.theme.system', fallbackLabel: '跟随系统' },
  { value: 'light', labelKey: 'portal.theme.light', fallbackLabel: '浅色模式' },
  { value: 'dark', labelKey: 'portal.theme.dark', fallbackLabel: '深色模式' },
];

function ThemeModeIcon({ mode, className }: { mode: PortalColorMode; className?: string }) {
  if (mode === 'light') {
    return <Sun aria-hidden="true" className={clsx('h-4 w-4', className)} />;
  }
  if (mode === 'dark') {
    return <Moon aria-hidden="true" className={clsx('h-4 w-4', className)} />;
  }
  return <Monitor aria-hidden="true" className={clsx('h-4 w-4', className)} />;
}

export function ThemeSwitcher({
  defaultColorMode,
  messages,
  variant = 'menu',
  className,
}: ThemeSwitcherProps) {
  const mode = useSyncExternalStore(
    subscribeColorMode,
    () => readStoredColorMode() ?? defaultColorMode,
    () => defaultColorMode,
  );

  const handleSelectMode = (nextMode: PortalColorMode) => {
    persistColorMode(nextMode);
  };

  const switchLabel = translatePortal(messages, 'portal.theme.switchLabel', '切换主题模式');

  if (variant === 'segmented') {
    return (
      <div
        role="radiogroup"
        aria-label={switchLabel}
        className={clsx(
          'grid grid-cols-3 gap-1 rounded-lg border border-portal-border bg-portal-canvas p-1',
          className,
        )}
      >
        {THEME_OPTIONS.map((option) => {
          const label = translatePortal(messages, option.labelKey, option.fallbackLabel);
          const active = mode === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => handleSelectMode(option.value)}
              className={clsx(
                'inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-medium transition-colors',
                active
                  ? 'bg-portal-surface text-portal-primary shadow-xs ring-1 ring-portal-border'
                  : 'text-portal-text-secondary hover:text-portal-text-primary',
              )}
            >
              <ThemeModeIcon mode={option.value} className="h-3.5 w-3.5" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={switchLabel}
        data-theme-mode={mode}
        className={clsx(
          'inline-flex h-9 w-9 items-center justify-center rounded-md border border-portal-border bg-portal-surface text-portal-text-secondary transition-colors hover:border-portal-border-strong hover:text-portal-text-primary',
          className,
        )}
      >
        <ThemeModeIcon mode={mode} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={6} align="end" className="z-50">
          <Menu.Popup className="min-w-36 rounded-lg border border-portal-border bg-portal-elevated p-1 shadow-lg">
            <Menu.RadioGroup
              value={mode}
              onValueChange={(value) => {
                if (value === 'system' || value === 'light' || value === 'dark') {
                  handleSelectMode(value);
                }
              }}
            >
              {THEME_OPTIONS.map((option) => {
                const label = translatePortal(messages, option.labelKey, option.fallbackLabel);
                return (
                  <Menu.RadioItem
                    key={option.value}
                    value={option.value}
                    closeOnClick={false}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-2 text-xs font-medium text-portal-text-regular outline-none transition-colors data-[highlighted]:bg-portal-subtle data-[highlighted]:text-portal-text-primary"
                  >
                    <span className="inline-flex items-center gap-2">
                      <ThemeModeIcon mode={option.value} className="h-3.5 w-3.5" />
                      <span>{label}</span>
                    </span>
                    <Menu.RadioItemIndicator>
                      <Check aria-hidden="true" className="h-3.5 w-3.5 text-portal-primary" />
                    </Menu.RadioItemIndicator>
                  </Menu.RadioItem>
                );
              })}
            </Menu.RadioGroup>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
