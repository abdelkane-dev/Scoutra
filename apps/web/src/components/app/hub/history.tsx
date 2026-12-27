'use client';
import { RotateCcw } from 'lucide-react';
import {
  Button,
  Panel,
  PanelHeader,
  PanelTitle,
  Status,
  toast,
  type StatusTone,
} from '@scoutra/ui';
import { apiSend } from '@/lib/api';
import { HUB, type ManagedConnection, type Failure, type SyncRun } from '@/lib/hub-api';
import { useFormat, useT } from '@/lib/i18n/client';
import { useV2 } from '@/lib/v2-api';
import { Gate } from '../v2/shared';
import { useEventLabel } from './shared';

const TONE: Record<SyncRun['status'], StatusTone> = {
  running: 'none',
  success: 'ok',
  partial: 'warn',
  failed: 'bad',
};

export function Runs({ conn }: { conn: ManagedConnection }) {
  const t = useT();
  const fmt = useFormat();
  const runs = useV2<{ items: SyncRun[] }>(HUB.runs(conn.id));
  const items = runs.data?.items ?? [];
  return (
    <Panel aria-labelledby="h-runs">
      <PanelHeader>
        <div className="min-w-0 flex-1">
          <PanelTitle id="h-runs">{t('hub.runs.title')}</PanelTitle>
        </div>
        <Button size="sm" variant="ghost" onClick={runs.reload}>
          {t('hub.runs.reload')}
        </Button>
      </PanelHeader>
      <Gate
        bare
        rows={3}
        loading={runs.loading}
        error={runs.error}
        unavailable={runs.unavailable}
        reload={runs.reload}
      >
        {items.length === 0 ? (
          <p className="px-4 py-4 text-copy-14 text-ink-3">{t('hub.runs.none')}</p>
        ) : (
          <div
            className="max-h-96 overflow-auto"
            tabIndex={0}
            role="region"
            aria-labelledby="h-runs"
          >
            <table className="w-full text-copy-14">
              <thead className="sticky top-0 bg-sunken text-left text-label-13 text-ink-3">
                <tr className="h-9">
                  {(['date', 'kind', 'status', 'counts'] as const).map((k) => (
                    <th key={k} scope="col" className="px-4 font-medium">
                      {t(`hub.runs.${k}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.id} className="h-11 border-t border-line">
                    <td className="whitespace-nowrap px-4 tnum">
                      {new Date(r.startedAt).toLocaleString(fmt.tag, {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </td>
                    <td className="px-4">{t(`hub.runs.kinds.${r.kind}`)}</td>
                    <td className="px-4">
                      <Status tone={TONE[r.status]}>{t(`hub.runs.states.${r.status}`)}</Status>
                      {r.errorCode ? (
                        <code className="ml-2 text-label-12 text-ink-3">{r.errorCode}</code>
                      ) : null}
                      {r.log?.some((l) => l.code === 'manual_action_required') ? (
                        <p className="max-w-[40ch] text-label-12 font-normal text-warn">
                          {t('hub.runs.manual')}
                        </p>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-4 tnum">
                      {[r.created, r.updated, r.skipped, r.failed].join(' / ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Gate>
    </Panel>
  );
}

export function Failures({ conn }: { conn: ManagedConnection }) {
  const t = useT();
  const fmt = useFormat();
  const label = useEventLabel();
  const list = useV2<{ items: Failure[] }>(HUB.failures);
  const items = (list.data?.items ?? []).filter((f) => f.consumer.includes(conn.id));
  const replay = async (id: string) => {
    const r = await apiSend(HUB.replay(id), 'POST');
    if (r.error) return toast(r.error.message || t('v2.na.error', { code: r.error.code }));
    toast(t('hub.failures.replayed'));
    list.reload();
  };
  return (
    <Panel aria-labelledby="h-fail">
      <PanelHeader>
        <PanelTitle id="h-fail">{t('hub.failures.title')}</PanelTitle>
      </PanelHeader>
      <Gate
        bare
        rows={2}
        loading={list.loading}
        error={list.error}
        unavailable={list.unavailable}
        reload={list.reload}
      >
        {items.length === 0 ? (
          <p className="px-4 py-4 text-copy-14 text-ink-3">{t('hub.failures.none')}</p>
        ) : (
          <ul className="divide-y divide-line">
            {items.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-label-14 font-medium">{label(f.event)}</p>
                  <p className="flex flex-wrap gap-x-3 text-label-12 font-normal text-ink-3 tnum">
                    <span>{new Date(f.occurredAt).toLocaleString(fmt.tag)}</span>
                    <span>{t('hub.failures.attempts', { n: f.attempts })}</span>
                    {f.errorCode ? <code>{f.errorCode}</code> : null}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  className="max-sm:h-11"
                  onClick={() => void replay(f.id)}
                >
                  <RotateCcw aria-hidden strokeWidth={1.75} />
                  {t('hub.failures.replay')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Gate>
    </Panel>
  );
}
