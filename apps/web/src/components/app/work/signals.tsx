'use client';
import * as React from 'react';
import { ExternalLink } from 'lucide-react';
import { Badge, CountryCode, EmptyState, Panel } from '@scoutra/ui';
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
  return (
    <div className="grid min-w-0 content-start gap-3">
      <div
        className="flex gap-1.5 overflow-x-auto pb-1"
        role="group"
        aria-label={t('app.common.filter')}
      >
        {['all', ...present].map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={type === k}
            onClick={() => setType(k)}
            className="h-8 shrink-0 rounded-sm border border-line bg-surface px-2.5 text-label-13 text-ink-2 hover:border-line-strong aria-pressed:border-accent-line aria-pressed:bg-accent-soft aria-pressed:text-ink max-sm:h-10"
          >
            {k === 'all' ? t('app.common.all') : t(`work.signalNames.${k}` as MessageKey)}
          </button>
        ))}
      </div>
      {signals.loading || signals.error ? (
        <Loading error={signals.error} reload={signals.reload} />
      ) : !signals.data?.items.length ? (
        <Panel>
          <EmptyState art="chart" title={t('crm.empty.signals')}>
            {t('crm.empty.signalsBody')}
          </EmptyState>
        </Panel>
      ) : (
        <ol className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
          {signals.data.items.map((s) => {
            const href = safeHref(s.url);
            return (
              <li
                key={s.id}
                className="grid gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[150px_minmax(0,1fr)_auto]"
              >
                <span>
                  <Badge tone="outline">
                    {SIGNAL_KEYS.includes(s.type as never)
                      ? t(`work.signalNames.${s.type}` as MessageKey)
                      : s.type}
                  </Badge>
                </span>
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-label-14 font-semibold">
                    <button
                      type="button"
                      className="truncate hover:underline"
                      onClick={() => setOpen(s.prospectId)}
                    >
                      {s.prospectName}
                    </button>
                    {s.countryCode ? <CountryCode code={s.countryCode} /> : null}
                    <span className="text-label-12 font-normal text-ink-3">
                      {dt(fmt.tag, s.at)}
                    </span>
                  </p>
                  <p className="text-copy-14 text-ink-2">{s.text}</p>
                  <p className="flex items-center gap-2 text-label-12 font-normal text-ink-3">
                    {t('app.common.source')} : {s.source}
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
              </li>
            );
          })}
        </ol>
      )}
      <ProspectPanel id={open} onClose={() => setOpen(null)} />
    </div>
  );
}
