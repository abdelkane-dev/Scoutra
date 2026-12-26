'use client';
import Link from 'next/link';
import { Play, Pause } from 'lucide-react';
import { Button, EmptyState, Panel, Status, Tooltip, cn, toast } from '@scoutra/ui';
import type { MessageKey } from '@scoutra/i18n';
import { useFormat, useT } from '@/lib/i18n/client';
import { apiSend } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import type { ApiCampaign, ApiCampaignList, ApiCredits } from '@/lib/api-types';
import { DataTable, type Column } from '../data-table';
import { usePerm } from '../app-provider';
import { Loading, dt, err } from './shared';

/* ---------------- Campagnes ---------------- */
export function CampaignsView() {
  const t = useT();
  const fmt = useFormat();
  const { can } = usePerm();
  const list = useApi<ApiCampaignList>('/api/campaigns?limit=100');
  const credits = useApi<ApiCredits>('/api/credits');
  const act = async (c: ApiCampaign, action: 'pause' | 'resume' | 'cancel') => {
    const r = await apiSend(`/api/campaigns/${c.id}/${action}`, 'POST', {});
    if (r.error) return err(t, r.error);
    toast(
      action === 'pause'
        ? t('crm.paused')
        : action === 'resume'
          ? t('crm.resume')
          : t('live.cancelled'),
    );
    list.reload();
  };
  const tone = (s: string) =>
    s === 'running'
      ? 'ok'
      : s === 'paused' || s === 'awaiting_confirmation'
        ? 'warn'
        : s === 'failed'
          ? 'bad'
          : 'none';
  const statusLabel = (s: string) =>
    s === 'paused'
      ? t('crm.paused')
      : s === 'running'
        ? t('work.campaigns.status.running')
        : s === 'completed'
          ? t('work.campaigns.status.done')
          : s === 'awaiting_confirmation'
            ? t('live.targetTitle')
            : s === 'interpreting'
              ? t('app.agents.interpret')
              : s === 'failed'
                ? t('live.failed').split('.')[0]!
                : t('live.cancelled');
  const cols: Column<ApiCampaign>[] = [
    {
      id: 'name',
      header: t('work.campaigns.colName'),
      primary: true,
      sortValue: (c) => c.name,
      cell: (c) => (
        <span className="block min-w-0 max-w-[380px]">
          <b className="block truncate font-semibold">{c.name}</b>
          <span className="block truncate text-label-12 font-normal text-ink-3">
            {t(`prospectingModels.${c.model}` as MessageKey)}
          </span>
        </span>
      ),
    },
    {
      id: 'status',
      header: t('work.campaigns.colStatus'),
      sortValue: (c) => c.status,
      cell: (c) => <Status tone={tone(c.status)}>{statusLabel(c.status)}</Status>,
    },
    {
      id: 'delivered',
      header: t('work.campaigns.colDelivered'),
      align: 'right',
      sortValue: (c) => c.counts?.delivered ?? 0,
      cell: (c) => c.counts?.delivered ?? 0,
    },
    {
      id: 'credits',
      header: t('work.campaigns.colCredits'),
      align: 'right',
      cell: (c) =>
        c.credits ? `${fmt.n(c.credits.consumed)} / ${fmt.n(c.credits.reserved)}` : '—',
      mobileHidden: true,
    },
    {
      id: 'created',
      header: t('work.campaigns.colCreated'),
      sortValue: (c) => c.createdAt,
      cell: (c) => <span className="text-ink-3">{dt(fmt.tag, c.createdAt)}</span>,
      mobileHidden: true,
    },
    {
      id: 'act',
      header: '',
      cell: (c) =>
        can('campaign:write') ? (
          <span className="inline-flex gap-1">
            {c.status === 'running' ? (
              <Tooltip content={t('crm.pause')}>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t('crm.pause')}
                  onClick={() => void act(c, 'pause')}
                >
                  <Pause aria-hidden strokeWidth={1.75} />
                </Button>
              </Tooltip>
            ) : null}
            {c.status === 'paused' ? (
              <Tooltip content={t('crm.resume')}>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t('crm.resume')}
                  onClick={() => void act(c, 'resume')}
                >
                  <Play aria-hidden strokeWidth={1.75} />
                </Button>
              </Tooltip>
            ) : null}
            {['running', 'paused', 'awaiting_confirmation'].includes(c.status) ? (
              <Button size="sm" variant="ghost" onClick={() => void act(c, 'cancel')}>
                {t('live.cancel')}
              </Button>
            ) : null}
          </span>
        ) : null,
    },
  ];
  if (list.loading || list.error) return <Loading error={list.error} reload={list.reload} />;
  const running =
    list.data?.items.filter((c) => ['running', 'paused'].includes(c.status)).length ?? 0;
  if (!list.data?.items.length)
    return (
      <Panel>
        <EmptyState
          art="search"
          title={t('crm.empty.campaigns')}
          action={
            can('campaign:write') ? (
              <Link
                href="/search"
                className="text-label-14 font-medium text-accent-text hover:underline"
              >
                {t('home.newSearch')}
              </Link>
            ) : null
          }
        >
          {t('crm.empty.campaignsBody')}
        </EmptyState>
      </Panel>
    );
  const live = list.data.items.filter((c) =>
    ['interpreting', 'awaiting_confirmation', 'running', 'paused'].includes(c.status),
  );
  const done = list.data.items.filter((c) => c.status === 'completed');
  const deliveredTotal = done.reduce((a, c) => a + (c.counts?.delivered ?? 0), 0);
  return (
    <div className="grid gap-6">
      {/* En cours maintenant : un registre par campagne, comme dans la recherche */}
      <section aria-labelledby="h-live-camp" className="grid gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="h-live-camp" className="t-heading-16">
            {t('ui.campaigns.liveTitle')}
          </h2>
          <p className="text-label-12 font-normal text-ink-3">
            {t('ui.campaigns.summary', { n: done.length, delivered: fmt.n(deliveredTotal) })}
          </p>
        </div>
        {live.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line-strong px-5 py-4 text-copy-14 text-ink-2">
            {t('ui.campaigns.noneLive')}
          </p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {live.map((c) => {
              const step =
                c.status === 'interpreting' ? 0 : c.status === 'awaiting_confirmation' ? 1 : 3;
              return (
                <li key={c.id} className="grid gap-4 rounded-xl border border-line bg-surface p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-label-14 font-semibold">{c.name}</p>
                      <p className="truncate text-label-12 font-normal text-ink-3">{c.prompt}</p>
                    </div>
                    <Status tone={tone(c.status)} soft>
                      {statusLabel(c.status)}
                    </Status>
                  </div>
                  <ol
                    className="flex items-center gap-1"
                    aria-label={t('home.progressLabel', { done: step })}
                  >
                    {Array.from({ length: 6 }, (_, i) => (
                      <li
                        key={i}
                        className={cn(
                          'h-1.5 flex-1 rounded-full',
                          i < step ? 'bg-accent' : i === step ? 'bg-accent-line' : 'bg-sunken',
                        )}
                      />
                    ))}
                  </ol>
                  <p className="text-label-12 font-normal text-ink-3 tnum">
                    {t('home.delivered', { n: c.counts?.delivered ?? 0 })}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section aria-label={t('ui.campaigns.history')} className="grid gap-3">
        <h2 className="t-heading-16">{t('ui.campaigns.history')}</h2>
        <DataTable
          rows={list.data.items}
          columns={cols}
          getId={(c) => c.id}
          getLabel={(c) => c.name}
          searchText={(c) => `${c.name} ${c.prompt}`}
          caption={t('work.campaigns.title')}
          toolbarExtra={
            credits.data?.plan ? (
              <span className="text-label-12 text-ink-2 tnum">
                {t('work.campaigns.concurrent', {
                  n: running,
                  max: credits.data.plan.concurrentCampaigns,
                })}
              </span>
            ) : null
          }
        />
      </section>
    </div>
  );
}
