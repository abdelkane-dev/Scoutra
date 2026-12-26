'use client';
import * as React from 'react';
import Link from 'next/link';
import { CornerDownLeft, Sparkles } from 'lucide-react';
import { cn } from '@scoutra/ui';
import { useT } from '@/lib/i18n/client';

const ROWS = [
  'craft',
  'agency',
  'maker',
  'saas',
  'recruiting',
  'realestate',
  'sourcing',
  'ngo',
  'public',
] as const;

/** « Pour qui » : une liste de profils ; le profil choisi montre ce qu'il cherche et la phrase à écrire. */
export function WhoPicker() {
  const t = useT();
  const [active, setActive] = React.useState<(typeof ROWS)[number]>('craft');
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-10">
      <div
        role="tablist"
        aria-orientation="vertical"
        aria-label={t('marketing.who.colWho')}
        className="grid content-start border-t border-line"
      >
        {ROWS.map((r) => {
          const on = r === active;
          return (
            <button
              key={r}
              role="tab"
              id={`who-${r}`}
              aria-selected={on}
              aria-controls="who-panel"
              type="button"
              onClick={() => setActive(r)}
              className={cn(
                'group flex min-h-12 items-center justify-between gap-4 border-b border-line text-left text-[17px] leading-6 transition-colors [font-stretch:106%]',
                on ? 'text-ink' : 'text-ink-3 hover:text-ink',
              )}
            >
              <span className="flex items-center gap-3">
                <span
                  aria-hidden
                  className={cn(
                    'size-1.5 rounded-full transition-colors',
                    on ? 'bg-accent' : 'bg-transparent group-hover:bg-line-strong',
                  )}
                />
                {t(`marketing.who.rows.${r}.who`)}
              </span>
            </button>
          );
        })}
      </div>
      <div
        id="who-panel"
        role="tabpanel"
        aria-labelledby={`who-${active}`}
        className="grid content-start gap-6 rounded-xl border border-line bg-surface p-5 sm:p-8"
      >
        <div>
          <p className="text-label-13 font-normal text-ink-3">{t('marketing.who.colWant')}</p>
          <p className="mt-1 t-heading-28 text-balance">{t(`marketing.who.rows.${active}.want`)}</p>
        </div>
        <div>
          <p className="text-label-13 font-normal text-ink-3">{t('marketing.who.colAsk')}</p>
          <div className="mt-2 flex items-start gap-3 rounded-lg border border-line bg-canvas px-4 py-3.5">
            <Sparkles
              className="mt-0.5 size-4 shrink-0 text-accent-text"
              strokeWidth={1.75}
              aria-hidden
            />
            <p className="flex-1 text-copy-16 text-ink">{t(`marketing.who.rows.${active}.ask`)}</p>
            <CornerDownLeft
              className="mt-1 size-4 shrink-0 text-ink-3"
              strokeWidth={1.75}
              aria-hidden
            />
          </div>
        </div>
        <Link
          href="/signup"
          className="inline-flex h-10 w-fit items-center rounded-md bg-ink px-4 text-label-14 text-surface hover:bg-ink/85"
        >
          {t('ui.landing.whoTry')}
        </Link>
      </div>
    </div>
  );
}
