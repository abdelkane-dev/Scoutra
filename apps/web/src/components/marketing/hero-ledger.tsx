'use client';
import * as React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Check, RotateCcw } from 'lucide-react';
import { cn } from '@scoutra/ui';
import { useT } from '@/lib/i18n/client';

/* Données de démonstration (fictives), affichées comme telles. */
const AGENTS = [
  ['interpret', 'interpretOut', 0, '0,8 s'],
  ['search', 'searchOut', 412, '14 s'],
  ['enrich', 'enrichOut', 236, '52 s'],
  ['verify', 'verifyOut', 184, '41 s'],
  ['score', 'scoreOut', 0, '6 s'],
  ['write', 'writeOut', 38, '19 s'],
] as const;

const RESULTS = [
  ['Clinique des Almadies', 'Dakar', 'SN', 94],
  ['MediDistrib Plateau', 'Abidjan', 'CI', 91],
  ['Cabinet Bellecour Santé', 'Lyon', 'FR', 88],
  ['Bayou Surgical Supply', 'Houston', 'US', 86],
  ['Atlas Médical', 'Casablanca', 'MA', 83],
] as const;

const TICK = 650;

/**
 * Relevé d'une recherche : les six agents se passent le relais puis les prospects arrivent, triés.
 * Rendu final côté serveur (lisible sans JavaScript) ; l'animation rejoue l'ordre réel des étapes
 * une seule fois au chargement, et pas du tout si l'utilisateur demande moins de mouvement.
 */
export function HeroLedger() {
  const t = useT();
  const reduce = useReducedMotion();
  const [step, setStep] = React.useState(AGENTS.length + 1);
  const [run, setRun] = React.useState(0);

  React.useEffect(() => {
    if (reduce) return;
    setStep(0);
    let i = 0;
    const id = window.setInterval(() => {
      i += 1;
      setStep(i);
      if (i > AGENTS.length) window.clearInterval(id);
    }, TICK);
    return () => window.clearInterval(id);
  }, [reduce, run]);

  const finished = step > AGENTS.length;
  return (
    <figure
      aria-label={t('marketing.hero.stageLabel')}
      className="relative overflow-hidden rounded-xl bg-inverse text-inverse-ink shadow-[0_40px_80px_-40px_rgba(20,22,27,0.55)] ring-1 ring-inverse-line"
    >
      <div className="flex items-center gap-3 border-b border-inverse-line px-4 py-3 sm:px-5">
        <span className="flex gap-1.5 max-sm:hidden" aria-hidden>
          <i className="size-2.5 rounded-full bg-inverse-line" />
          <i className="size-2.5 rounded-full bg-inverse-line" />
          <i className="size-2.5 rounded-full bg-inverse-line" />
        </span>
        <span className="text-label-12 text-inverse-2 max-sm:hidden">
          {t('ui.landing.ledgerTitle')}
        </span>
        <span className="ml-auto inline-flex h-6 items-center rounded-xs border border-dashed border-inverse-2/50 px-1.5 text-label-12 text-inverse-2">
          {t('marketing.hero.demo')}
        </span>
        <button
          type="button"
          onClick={() => setRun((r) => r + 1)}
          className="inline-flex h-7 items-center gap-1.5 rounded-sm px-2 text-label-12 text-inverse-2 hover:bg-white/10 hover:text-inverse-ink"
        >
          <RotateCcw className="size-3.5" strokeWidth={1.75} aria-hidden />
          {t('marketing.hero.replay')}
        </button>
      </div>

      <div className="grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* Colonne agents */}
        <div className="border-inverse-line p-4 sm:p-5 lg:border-r">
          <p className="rounded-md border border-inverse-line bg-white/[0.03] px-3 py-2.5 text-[13.5px] leading-[20px] text-inverse-ink">
            {t('ui.landing.demoQuery')}
          </p>
          <ol className="relative mt-4 grid gap-0.5" aria-label={t('marketing.hero.agentsLabel')}>
            <span
              aria-hidden
              className="absolute bottom-4 left-[11px] top-4 w-0 border-l border-dashed border-inverse-line"
            />
            {AGENTS.map(([key, out, n, dur], i) => {
              const state = step > i ? 'done' : step === i ? 'run' : 'wait';
              return (
                <li
                  key={key}
                  className="relative grid grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-3 py-1.5"
                >
                  <span
                    className={cn(
                      'relative z-10 grid size-[22px] place-items-center rounded-full border text-[10px] transition-colors duration-300',
                      state === 'done' && 'border-accent bg-accent text-on-accent',
                      state === 'run' && 'border-accent bg-inverse',
                      state === 'wait' && 'border-inverse-line bg-inverse',
                    )}
                  >
                    {state === 'done' ? (
                      <Check className="size-3" strokeWidth={3} aria-hidden />
                    ) : state === 'run' ? (
                      <i className="size-2 animate-[sc-pulse_1s_ease-in-out_infinite] rounded-full bg-accent" />
                    ) : null}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-label-13 text-inverse-ink">
                      {t(`marketing.agents.${key}`)}
                    </span>
                    <span
                      className={cn(
                        'block truncate text-label-12 font-normal transition-opacity duration-300',
                        state === 'done' ? 'text-inverse-2 opacity-100' : 'opacity-0',
                      )}
                    >
                      {t(`marketing.agents.${out}`, { n })}
                    </span>
                  </span>
                  <span
                    className={cn(
                      'text-label-12 font-normal text-inverse-2 tnum transition-opacity',
                      state === 'done' ? 'opacity-100' : 'opacity-0',
                    )}
                  >
                    {dur}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>

        {/* Colonne résultats */}
        <div className="border-t border-inverse-line p-4 sm:p-5 lg:border-t-0">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-label-14 text-inverse-ink">{t('marketing.hero.kept', { n: 38 })}</p>
            <p className="text-label-12 font-normal text-inverse-2">
              {t('ui.landing.analysedOf', { n: 412 })}
            </p>
          </div>
          <table className="mt-3 w-full text-left">
            <caption className="sr-only">{t('ui.landing.resultsCaption')}</caption>
            <thead>
              <tr className="text-label-12 text-inverse-2">
                <th className="py-2 font-normal">{t('ui.landing.colProspect')}</th>
                <th className="py-2 font-normal max-sm:hidden">{t('ui.landing.colCity')}</th>
                <th className="py-2 text-right font-normal">{t('ui.landing.colScore')}</th>
              </tr>
            </thead>
            <tbody>
              {RESULTS.map(([name, city, cc, score], i) => (
                <motion.tr
                  key={`${run}-${name}`}
                  className="border-t border-inverse-line"
                  initial={false}
                  animate={finished ? { opacity: 1, y: 0 } : { opacity: 0, y: 6 }}
                  transition={{ duration: 0.3, delay: finished ? i * 0.08 : 0 }}
                >
                  <td className="py-2.5 pr-3">
                    <span className="block truncate text-label-13 text-inverse-ink">{name}</span>
                    <span className="block text-label-12 font-normal text-inverse-2 sm:hidden">
                      {city} · {cc}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 text-label-13 font-normal text-inverse-2 max-sm:hidden">
                    <span className="inline-flex items-center gap-2">
                      {city}
                      <abbr className="rounded-xs bg-white/[0.07] px-1 text-[11px] font-semibold no-underline">
                        {cc}
                      </abbr>
                    </span>
                  </td>
                  <td className="py-2.5 text-right">
                    <span className="inline-flex items-center gap-2">
                      <span
                        className="h-1 w-12 overflow-hidden rounded-full bg-white/10"
                        aria-hidden
                      >
                        <span
                          className="block h-full origin-left rounded-full bg-accent"
                          style={{ transform: `scaleX(${score / 100})` }}
                        />
                      </span>
                      <b className="w-6 text-label-13 font-semibold tnum">{score}</b>
                    </span>
                  </td>
                </motion.tr>
              ))}
            </tbody>
          </table>
          <p className="mt-4 rounded-md bg-white/[0.04] px-3 py-2.5 text-label-12 font-normal leading-[18px] text-inverse-2">
            {t('ui.landing.whyTop')}
          </p>
        </div>
      </div>
    </figure>
  );
}
