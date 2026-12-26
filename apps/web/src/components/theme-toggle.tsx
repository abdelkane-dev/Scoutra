'use client';
import * as React from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { cn, Tooltip } from '@scoutra/ui';
import { useT } from '@/lib/i18n/client';
import { applyTheme, parseTheme, THEME_COOKIE, type ThemePref } from '@/lib/theme';

function readPref(): ThemePref {
  const m = document.cookie.match(new RegExp(`(?:^|; )${THEME_COOKIE}=([^;]*)`));
  return parseTheme(m?.[1]);
}

const ORDER: ThemePref[] = ['light', 'dark', 'system'];
const ICON = { light: Sun, dark: Moon, system: Monitor } as const;

/** Bascule clair → sombre → système (persistée dans un cookie, rendue par le serveur). */
export function ThemeToggle({ className, withLabel }: { className?: string; withLabel?: boolean }) {
  const t = useT();
  const [pref, setPref] = React.useState<ThemePref>('system');
  React.useEffect(() => setPref(readPref()), []);
  const next = ORDER[(ORDER.indexOf(pref) + 1) % ORDER.length]!;
  const Icon = ICON[pref];
  const label = t('ui.theme.switch', { theme: t(`ui.theme.${next}`) });
  const button = (
    <button
      type="button"
      aria-label={label}
      onClick={() => {
        applyTheme(next);
        setPref(next);
      }}
      className={cn(
        'inline-flex items-center gap-2 rounded-sm text-ink-3 transition-colors hover:bg-hover hover:text-ink',
        withLabel ? 'h-9 px-2 text-label-13' : 'size-9 justify-center',
        className,
      )}
    >
      <Icon className="size-4" strokeWidth={1.75} aria-hidden />
      {withLabel ? <span>{t(`ui.theme.${pref}`)}</span> : null}
    </button>
  );
  return withLabel ? button : <Tooltip content={label}>{button}</Tooltip>;
}
