'use client';
import * as React from 'react';
import { Button, EmptyState, Panel, SkeletonRows } from '@scoutra/ui';
import { useFormat, useT } from '@/lib/i18n/client';
import { useApi } from '@/lib/use-api';
import { OperatorError } from './organizations-view';

interface AuditPage {
  items: {
    id: string;
    at: string;
    action: string;
    operatorUserId: string;
    operator: string | null;
    organizationId: string | null;
    metadata: unknown;
  }[];
  nextBefore: string | null;
}

/** Journal des actions opérateur (GET /api/operator/audit), paginé par date. */
export function AuditView() {
  const t = useT();
  const fmt = useFormat();
  const [before, setBefore] = React.useState<string | null>(null);
  const page = useApi<AuditPage>(
    `/api/operator/audit?limit=50${before ? `&before=${encodeURIComponent(before)}` : ''}`,
  );
  return (
    <>
      <div>
        <h1 className="t-title">{t('ui.operator.auditTitle')}</h1>
        <p className="mt-1 max-w-[70ch] text-copy-14 text-ink-3">{t('ui.operator.auditLede')}</p>
      </div>
      {page.error ? (
        <OperatorError error={page.error} />
      ) : (
        <Panel className="overflow-hidden">
          {page.loading ? (
            <SkeletonRows rows={8} />
          ) : !page.data?.items.length ? (
            <EmptyState art="list" title={t('ui.operator.auditEmpty')} />
          ) : (
            <ol className="divide-y divide-line">
              {page.data.items.map((a) => (
                <li
                  key={a.id}
                  className="grid gap-1 px-5 py-3 text-label-13 sm:grid-cols-[180px_minmax(0,1fr)_auto] sm:items-center sm:gap-4"
                >
                  <time className="text-label-12 font-normal text-ink-3 tnum">
                    {new Date(a.at).toLocaleString(fmt.tag)}
                  </time>
                  <span className="min-w-0">
                    <b className="font-semibold">{a.action}</b>
                    <span className="ml-2 text-ink-3">{a.operator ?? a.operatorUserId}</span>
                  </span>
                  <span className="truncate text-label-12 font-normal text-ink-3">
                    {a.organizationId ?? '—'}
                  </span>
                </li>
              ))}
            </ol>
          )}
          {before || page.data?.nextBefore ? (
            <div className="flex justify-between border-t border-line px-5 py-3">
              <Button size="sm" disabled={!before} onClick={() => setBefore(null)}>
                {t('ui.operator.latest')}
              </Button>
              <Button
                size="sm"
                disabled={!page.data?.nextBefore}
                onClick={() => setBefore(page.data?.nextBefore ?? null)}
              >
                {t('ui.operator.older')}
              </Button>
            </div>
          ) : null}
        </Panel>
      )}
    </>
  );
}
