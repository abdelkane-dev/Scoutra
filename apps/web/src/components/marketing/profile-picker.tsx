'use client';
import * as React from 'react';
import Link from 'next/link';
import { buttonVariants, cn } from '@scoutra/ui';
import { useT } from '@/lib/i18n/client';

const PROFILES = ['beginner', 'freelance', 'local', 'agency', 'org', 'expert'] as const;
type P = (typeof PROFILES)[number];

/** Parcours par profil : un onglet par façon de vendre, la première semaine décrite en 3 étapes. */
export function ProfilePicker() {
  const t = useT();
  const [active, setActive] = React.useState<P>('beginner');
  const refs = React.useRef<Record<string, HTMLButtonElement | null>>({});
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const d =
      e.key === 'ArrowDown' || e.key === 'ArrowRight'
        ? 1
        : e.key === 'ArrowUp' || e.key === 'ArrowLeft'
          ? -1
          : 0;
    if (!d) return;
    e.preventDefault();
    const n = PROFILES[(i + d + PROFILES.length) % PROFILES.length]!;
    setActive(n);
    refs.current[n]?.focus();
  };
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-12">
      <div
        role="tablist"
        aria-orientation="vertical"
        aria-label={t('v2.landing.whoTabs')}
        className="grid content-start border-t border-line"
      >
        {PROFILES.map((p, i) => {
          const on = p === active;
          return (
            <button
              key={p}
              ref={(el) => {
                refs.current[p] = el;
              }}
              role="tab"
              id={`pf-${p}`}
              aria-selected={on}
              aria-controls="pf-panel"
              tabIndex={on ? 0 : -1}
              type="button"
              onClick={() => setActive(p)}
              onKeyDown={(e) => onKey(e, i)}
              className={cn(
                'group flex min-h-14 items-center gap-3 border-b border-line text-left text-[18px] leading-6 transition-colors [font-stretch:108%]',
                on ? 'text-ink' : 'text-ink-3 hover:text-ink',
              )}
            >
              <span
                aria-hidden
                className={cn(
                  'size-2 rounded-full transition-colors',
                  on ? 'bg-accent' : 'bg-transparent group-hover:bg-line-strong',
                )}
              />
              {t(`v2.landing.profiles.${p}.who`)}
            </button>
          );
        })}
      </div>
      <div
        id="pf-panel"
        role="tabpanel"
        aria-labelledby={`pf-${active}`}
        className="grid content-start gap-6 rounded-2xl border border-line bg-surface p-6 sm:p-8"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <p className="max-w-[34ch] text-[24px] font-semibold leading-8 tracking-[-0.02em] [font-stretch:110%]">
            {t(`v2.landing.profiles.${active}.need`)}
          </p>
          <span className="inline-flex h-6 items-center rounded-xs border border-line px-1.5 text-label-12 text-ink-2">
            {t(`v2.landing.profiles.${active}.level`)}
          </span>
        </div>
        <ol className="relative grid gap-4">
          <span
            aria-hidden
            className="absolute bottom-3 left-[13px] top-3 border-l border-dashed border-line-strong"
          />
          {(['s1', 's2', 's3'] as const).map((s, i) => (
            <li key={s} className="relative grid grid-cols-[28px_minmax(0,1fr)] gap-3">
              <span className="relative z-10 grid size-7 place-items-center rounded-full border border-line-strong bg-surface text-label-12 font-semibold tnum">
                {i + 1}
              </span>
              <p className="pt-0.5 text-copy-16 text-ink-2">
                {t(`v2.landing.profiles.${active}.steps.${s}`)}
              </p>
            </li>
          ))}
        </ol>
        <Link
          href={`/signup?profile=${active}`}
          className={cn(buttonVariants({ variant: 'ink', size: 'lg' }), 'justify-self-start')}
        >
          {t('v2.landing.whoCta')}
        </Link>
      </div>
    </div>
  );
}
