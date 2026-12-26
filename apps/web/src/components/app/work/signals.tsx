'use client';
import * as React from 'react';
import { ExternalLink } from 'lucide-react';
import { Badge, CountryCode, EmptyState, Panel, Score, cn } from '@scoutra/ui';
import type { MessageKey } from '@scoutra/i18n';
import { useFormat, useT } from '@/lib/i18n/client';
import { useApi } from '@/lib/use-api';
import { safeHref } from '@/lib/safe-url';
import type { ApiSignal } from '@/lib/api-types';
import { ProspectPanel } from '../prospect-panel';
import { Loading, SIGNAL_KEYS, dt } from './shared';

/* ---------------- Signaux ---------------- */
export function SignalsView() {
  const t = useT();
  const fmt = useFormat();
  const [type, setType] = React.useState<string>('all');
  const signals = useApi<{ items: ApiSignal[] }>(
    `/api/signals?days=90&limit=100${type === 'all' ? '' : `&types=${type}`}`,
  );
  const [open, setOpen] = React.useState<string | null>(null);
  const present = [
    'funding',
    'hiring',
    'public_tender',
    'new_company',
    'new_location',
    'recent_reviews',
    'outdated_website',
    'no_website',
  ];
  // Fil chronologique : signaux regroupés par jour, reliés par la trace.
  const items = signals.data?.items ?? [];
  const groups = items.reduce<{ day: string; items: ApiSignal[] }[]>((acc, sig) => {
    const day = new Date(sig.at).toLocaleDateString(fmt.tag, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
    const last = acc[acc.length - 1];
    if (last && last.day === day) last.items.push(sig);
    else acc.push({ day, items: [sig] });
    return acc;
  }, []);
  return (
    <div className="grid min-w-0 content-start gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
      <nav aria-label={t('app.common.filter')} className="lg:sticky lg:top-20 lg:self-start">
        <ul className="flex gap-1.5 overflow-x-auto pb-1 lg:grid lg:gap-0.5 lg:overflow-visible">
          {['all', ...present].map((k) => (
            <li key={k} className="shrink-0">
              <button
                type="button"
                aria-pressed={type === k}
                onClick={() => setType(k)}
                className="flex h-9 w-full items-center gap-2.5 rounded-md border border-line bg-surface px-3 text-left text-label-13 text-ink-2 hover:text-ink aria-pressed:border-ink aria-pressed:text-ink lg:border-transparent lg:bg-transparent lg:aria-pressed:border-line lg:aria-pressed:bg-surface"
              >
                <span
                  aria-hidden
                  className={cn(
                    'size-1.5 rounded-full',
                    type === k ? 'bg-accent' : 'bg-line-strong',
                  )}
                />
                {k === 'all' ? t('app.common.all') : t(`work.signalNames.${k}` as MessageKey)}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div className="min-w-0">
        {signals.loading || signals.error ? (
          <Loading error={signals.error} reload={signals.reload} />
        ) : !items.length ? (
          <Panel>
            <EmptyState art="chart" title={t('crm.empty.signals')}>
              {t('crm.empty.signalsBody')}
            </EmptyState>
          </Panel>
        ) : (
          <div className="grid gap-8">
            {groups.map((g) => (
              <section key={g.day} aria-label={g.day}>
                <h2 className="mb-3 text-label-13 text-ink-2 first-letter:uppercase">{g.day}</h2>
                <ol className="relative grid gap-3 pl-7">
                  <span
                    aria-hidden
                    className="absolute bottom-4 left-[7px] top-4 w-0 border-l border-dashed border-line-strong"
                  />
                  {g.items.map((sig) => {
                    const href = safeHref(sig.url);
                    return (
                      <li key={sig.id} className="relative">
                        <span
                          aria-hidden
                          className="absolute -left-7 top-4 grid size-[15px] place-items-center rounded-full border border-accent bg-surface"
                        >
                          <i className="size-[7px] rounded-full bg-accent" />
                        </span>
                        <article className="grid gap-2 rounded-xl border border-line bg-surface px-5 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                          <div className="min-w-0">
                            <p className="flex flex-wrap items-center gap-2">
                              <Badge tone="accent">
                                {SIGNAL_KEYS.includes(sig.type as never)
                                  ? t(`work.signalNames.${sig.type}` as MessageKey)
                                  : sig.type}
                              </Badge>
                              <button
                                type="button"
                                className="truncate text-label-14 font-semibold hover:underline"
                                onClick={() => setOpen(sig.prospectId)}
                              >
                                {sig.prospectName}
                              </button>
                              {sig.countryCode ? <CountryCode code={sig.countryCode} /> : null}
                            </p>
                            <p className="mt-1.5 text-copy-14 text-ink">{sig.text}</p>
                            <p className="mt-1 flex flex-wrap items-center gap-2 text-label-12 font-normal text-ink-3">
                              {t('app.common.source')} : {sig.source} · {dt(fmt.tag, sig.at)}
                              {href ? (
                                <a
                                  href={href}
                                  target="_blank"
                                  rel="noopener noreferrer nofollow"
                                  className="inline-flex items-center gap-1 text-accent-text hover:underline"
                                >
                                  <ExternalLink className="size-3" aria-hidden strokeWidth={1.75} />
                                  {new URL(href).hostname}
                                </a>
                              ) : null}
                            </p>
                          </div>
                          {sig.score !== null ? (
                            <Score value={sig.score} className="sm:justify-self-end" />
                          ) : null}
                        </article>
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}
          </div>
        )}
      </div>
      <ProspectPanel id={open} onClose={() => setOpen(null)} />
    </div>
  );
}
