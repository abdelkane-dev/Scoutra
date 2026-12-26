'use client';
import * as React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { CalendarClock, Check, Mail, Phone, RotateCcw, Target } from 'lucide-react';
import { cn } from '@scoutra/ui';
import { useT } from '@/lib/i18n/client';

/* Données de démonstration (fictives), affichées comme telles. */
const ROWS = [
  ['a', 'SN'],
  ['b', 'CI'],
  ['c', 'SN'],
  ['d', 'CI'],
] as const;

/**
 * Le moment fort de la landing : une phrase devient une mission, puis la file du matin.
 * Rendu final côté serveur (lisible sans JavaScript) ; l'animation rejoue l'arrivée des lignes
 * une seule fois, et pas du tout si l'utilisateur demande moins de mouvement.
 */
export function HeroToday() {
  const t = useT();
  const reduce = useReducedMotion();
  const [shown, setShown] = React.useState<number>(ROWS.length);
  const [run, setRun] = React.useState(0);
  React.useEffect(() => {
    if (reduce) return;
    setShown(0);
    let i = 0;
    const id = window.setInterval(() => {
      i += 1;
      setShown(i);
      if (i >= ROWS.length) window.clearInterval(id);
    }, 520);
    return () => window.clearInterval(id);
  }, [reduce, run]);

  return (
    <figure
      aria-label={t('v2.landing.stageLabel')}
      className="relative overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_40px_80px_-48px_rgba(20,22,27,0.45)]"
    >
      <div className="flex items-center gap-3 border-b border-line bg-canvas px-4 py-2.5 sm:px-5">
        <span className="inline-flex h-6 items-center rounded-xs border border-dashed border-line-strong px-1.5 text-label-12 text-ink-3">
          {t('v2.landing.demo')}
        </span>
        <button
          type="button"
          onClick={() => setRun((r) => r + 1)}
          className="ml-auto inline-flex h-7 items-center gap-1.5 rounded-sm px-2 text-label-12 text-ink-2 hover:bg-hover hover:text-ink"
        >
          <RotateCcw className="size-3.5" strokeWidth={1.75} aria-hidden />
          {t('v2.landing.replay')}
        </button>
      </div>
      <div className="grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* Demande et mission */}
        <div className="grid content-start gap-5 border-b border-line p-5 sm:p-6 lg:border-b-0 lg:border-r">
          <div className="grid gap-2">
            <p className="text-label-12 text-ink-3">{t('v2.landing.brief.label')}</p>
            <p className="text-[17px] leading-7 text-ink [font-stretch:104%]">
              « {t('v2.landing.brief.text')} »
            </p>
          </div>
          <div className="relative grid gap-3 rounded-xl border border-line bg-canvas p-4">
            <span
              aria-hidden
              className="absolute -top-5 left-6 h-5 border-l border-dashed border-line-strong"
            />
            <p className="flex items-center gap-2 text-label-14 font-semibold">
              <Target className="size-4 text-accent-text" strokeWidth={1.75} aria-hidden />
              {t('v2.landing.brief.mission')}
            </p>
            <dl className="grid grid-cols-3 gap-2 text-label-12">
              {(['cadence', 'budget', 'sources'] as const).map((k) => (
                <div key={k} className="rounded-md border border-line bg-surface px-2 py-1.5">
                  <dt className="sr-only">{k}</dt>
                  <dd className="text-ink-2">{t(`v2.landing.brief.${k}`)}</dd>
                </div>
              ))}
            </dl>
            <p className="flex flex-wrap gap-1.5">
              {['SN', 'CI'].map((c) => (
                <abbr
                  key={c}
                  className="rounded-xs border border-line bg-surface px-1.5 text-[11.5px] font-semibold leading-5 no-underline"
                >
                  {c}
                </abbr>
              ))}
            </p>
          </div>
          <p className="flex gap-2 border-l-2 border-accent pl-3 text-label-13 font-normal leading-5 text-ink-2">
            {t('v2.landing.brief.next')}
          </p>
        </div>

        {/* File du matin */}
        <div className="grid content-start">
          <div className="flex items-baseline justify-between gap-3 px-5 pb-2 pt-5 sm:px-6">
            <p className="t-heading-20">{t('v2.landing.queue.title')}</p>
            <p className="text-label-12 font-normal text-ink-3">
              {t('v2.landing.queue.date')} ·{' '}
              <span className="tnum">{t('v2.landing.queue.count', { n: ROWS.length })}</span>
            </p>
          </div>
          <ol className="grid">
            {ROWS.map(([k, cc], i) => {
              const email = k === 'c';
              const Icon = email ? Mail : Phone;
              const visible = i < shown;
              return (
                <motion.li
                  key={`${k}-${run}`}
                  initial={false}
                  animate={visible ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
                  transition={{ duration: 0.28, ease: [0.2, 0.7, 0.2, 1] }}
                  className="grid grid-cols-[32px_minmax(0,1fr)] gap-3 border-t border-line px-5 py-3.5 sm:px-6"
                >
                  <span
                    className={cn(
                      'mt-0.5 grid size-7 place-items-center rounded-full border text-label-12 font-semibold tnum',
                      i === 0
                        ? 'border-accent bg-accent text-on-accent'
                        : 'border-line-strong text-ink-2',
                    )}
                  >
                    {i + 1}
                  </span>
                  <div className="grid min-w-0 gap-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-label-14 font-semibold">
                        {t(`v2.landing.queueItems.${k}.name`)}
                      </span>
                      <abbr className="rounded-xs bg-sunken px-1.5 text-[11px] font-semibold leading-5 no-underline">
                        {cc}
                      </abbr>
                      <span className="text-label-12 font-normal text-ink-3">
                        {t(`v2.landing.queueItems.${k}.place`)}
                      </span>
                    </p>
                    <p className="text-copy-14 text-ink-2">
                      <span className="sr-only">{t('v2.landing.queue.why')} : </span>
                      {t(`v2.landing.queueItems.${k}.reason`)}
                    </p>
                    <p className="flex flex-wrap items-center gap-2 pt-0.5">
                      <span className="inline-flex h-6 items-center gap-1.5 rounded-xs border border-line px-1.5 text-label-12 text-ink-2">
                        <Icon className="size-3.5" strokeWidth={1.75} aria-hidden />
                        <span className="sr-only">{t('v2.landing.queue.channel')} : </span>
                        {t(`v2.landing.queueItems.${k}.channel`)}
                      </span>
                      {i === 0 ? (
                        <>
                          <span className="inline-flex h-6 items-center gap-1 rounded-sm bg-ink px-2 text-label-12 text-surface">
                            <Check className="size-3.5" strokeWidth={2} aria-hidden />
                            {t('v2.landing.queue.validate')}
                          </span>
                          <span className="inline-flex h-6 items-center gap-1 px-1 text-label-12 text-ink-3">
                            <CalendarClock className="size-3.5" strokeWidth={1.75} aria-hidden />
                            {t('v2.landing.queue.later')}
                          </span>
                        </>
                      ) : null}
                    </p>
                  </div>
                </motion.li>
              );
            })}
          </ol>
        </div>
      </div>
    </figure>
  );
}
