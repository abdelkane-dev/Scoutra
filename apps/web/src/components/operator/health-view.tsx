'use client';
import * as React from 'react';
import { RefreshCw } from 'lucide-react';
import {
  Button,
  EmptyState,
  Panel,
  PanelHeader,
  PanelTitle,
  SkeletonRows,
  Status,
} from '@scoutra/ui';
import { useFormat, useT } from '@/lib/i18n/client';
import { useApi } from '@/lib/use-api';
import { OperatorError } from './organizations-view';

interface Health {
  queue: { queue: string; state: string; count: number; oldestAt: string | null }[];
  jobErrors24h: { kind: string; errorCode: string; count: number; lastAt: string }[];
  campaigns: Record<string, number>;
  connectors24h: { connector: string; calls: number; failures: number; costMicroUsd: number }[];
  aiCosts: {
    last24hMicroUsd: number;
    last30dMicroUsd: number;
    bySource30d: {
      provider: string;
      source: string;
      inputTokens: number;
      outputTokens: number;
      costMicroUsd: number;
    }[];
  };
  allCosts30dMicroUsd: number;
}

const usd = (micro: number) => micro / 1_000_000;

/** Santé de la plateforme (GET /api/operator/health) : files, erreurs, connecteurs, coûts IA. */
export function HealthView() {
  const t = useT();
  const fmt = useFormat();
  const h = useApi<Health>('/api/operator/health');
  const money = (micro: number) => fmt.n(usd(micro), { style: 'currency', currency: 'USD' });
  const d = h.data;
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="t-title">{t('ui.operator.healthTitle')}</h1>
          <p className="mt-1 max-w-[70ch] text-copy-14 text-ink-3">{t('ui.operator.healthLede')}</p>
        </div>
        <Button onClick={h.reload}>
          <RefreshCw aria-hidden strokeWidth={1.75} />
          {t('ui.operator.refresh')}
        </Button>
      </div>
      {h.error ? (
        <OperatorError error={h.error} />
      ) : !d ? (
        <Panel>
          <SkeletonRows rows={6} />
        </Panel>
      ) : (
        <>
          <section
            aria-label={t('ui.operator.summary')}
            className="grid grid-cols-2 overflow-hidden rounded-xl border border-line bg-line [gap:1px] lg:grid-cols-4"
          >
            {[
              [t('ui.operator.running'), fmt.n(d.campaigns.running ?? 0)],
              [t('ui.operator.errors24h'), fmt.n(d.jobErrors24h.reduce((a, e) => a + e.count, 0))],
              [t('ui.operator.ai24h'), money(d.aiCosts.last24hMicroUsd)],
              [t('ui.operator.all30d'), money(d.allCosts30dMicroUsd)],
            ].map(([label, value]) => (
              <div key={label} className="grid gap-1 bg-surface px-5 py-4">
                <p className="text-label-12 font-normal text-ink-3">{label}</p>
                <p className="t-figure">{value}</p>
              </div>
            ))}
          </section>
          <div className="grid gap-6 xl:grid-cols-2">
            <Panel className="overflow-hidden">
              <PanelHeader className="px-5">
                <PanelTitle>{t('ui.operator.connectors')}</PanelTitle>
              </PanelHeader>
              {d.connectors24h.length === 0 ? (
                <EmptyState art="none" title={t('ui.operator.none')} />
              ) : (
                <table className="w-full text-left text-label-13">
                  <thead className="bg-canvas text-label-12 text-ink-3">
                    <tr>
                      <th className="px-5 py-2 font-normal">{t('ui.operator.connector')}</th>
                      <th className="px-3 py-2 text-right font-normal">{t('ui.operator.calls')}</th>
                      <th className="px-3 py-2 text-right font-normal">
                        {t('ui.operator.failures')}
                      </th>
                      <th className="px-5 py-2 text-right font-normal">
                        {t('ui.operator.colCost')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.connectors24h.map((c) => {
                      const rate = c.calls ? c.failures / c.calls : 0;
                      return (
                        <tr key={c.connector} className="border-t border-line">
                          <td className="px-5 py-2.5">{c.connector}</td>
                          <td className="px-3 py-2.5 text-right tnum">{fmt.n(c.calls)}</td>
                          <td className="px-3 py-2.5 text-right">
                            <Status tone={rate > 0.2 ? 'bad' : rate > 0 ? 'warn' : 'ok'}>
                              <span className="tnum">
                                {fmt.n(c.failures)} ({fmt.pct(rate)})
                              </span>
                            </Status>
                          </td>
                          <td className="px-5 py-2.5 text-right tnum">{money(c.costMicroUsd)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </Panel>
            <Panel className="overflow-hidden">
              <PanelHeader className="px-5">
                <PanelTitle>{t('ui.operator.queues')}</PanelTitle>
              </PanelHeader>
              {d.queue.length === 0 ? (
                <EmptyState art="none" title={t('ui.operator.none')} />
              ) : (
                <table className="w-full text-left text-label-13">
                  <thead className="bg-canvas text-label-12 text-ink-3">
                    <tr>
                      <th className="px-5 py-2 font-normal">{t('ui.operator.queue')}</th>
                      <th className="px-3 py-2 font-normal">{t('ui.operator.state')}</th>
                      <th className="px-3 py-2 text-right font-normal">{t('ui.operator.count')}</th>
                      <th className="px-5 py-2 text-right font-normal">
                        {t('ui.operator.oldest')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.queue.map((q) => (
                      <tr key={`${q.queue}-${q.state}`} className="border-t border-line">
                        <td className="px-5 py-2.5">{q.queue}</td>
                        <td className="px-3 py-2.5 text-ink-2">{q.state}</td>
                        <td className="px-3 py-2.5 text-right tnum">{fmt.n(q.count)}</td>
                        <td className="px-5 py-2.5 text-right text-ink-3 tnum">
                          {q.oldestAt ? new Date(q.oldestAt).toLocaleString(fmt.tag) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>
            <Panel className="overflow-hidden">
              <PanelHeader className="px-5">
                <PanelTitle>{t('ui.operator.jobErrors')}</PanelTitle>
              </PanelHeader>
              {d.jobErrors24h.length === 0 ? (
                <EmptyState art="shield" title={t('ui.operator.noErrors')} />
              ) : (
                <ul className="divide-y divide-line text-label-13">
                  {d.jobErrors24h.map((e) => (
                    <li
                      key={`${e.kind}-${e.errorCode}`}
                      className="flex justify-between gap-3 px-5 py-2.5"
                    >
                      <span>
                        {e.kind} · <span className="text-ink-3">{e.errorCode}</span>
                      </span>
                      <span className="tnum">
                        {fmt.n(e.count)} · {new Date(e.lastAt).toLocaleTimeString(fmt.tag)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel className="overflow-hidden">
              <PanelHeader className="px-5">
                <PanelTitle>{t('ui.operator.aiCosts')}</PanelTitle>
                <span className="ml-auto text-label-12 font-normal text-ink-3 tnum">
                  {t('ui.operator.last30', { v: money(d.aiCosts.last30dMicroUsd) })}
                </span>
              </PanelHeader>
              {d.aiCosts.bySource30d.length === 0 ? (
                <EmptyState art="none" title={t('ui.operator.none')} />
              ) : (
                <ul className="divide-y divide-line text-label-13">
                  {d.aiCosts.bySource30d.map((s) => (
                    <li
                      key={`${s.provider}-${s.source}`}
                      className="flex justify-between gap-3 px-5 py-2.5"
                    >
                      <span className="min-w-0 truncate">
                        {s.provider} · <span className="text-ink-3">{s.source}</span>
                      </span>
                      <span className="shrink-0 tnum">{money(s.costMicroUsd)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </>
      )}
    </>
  );
}
