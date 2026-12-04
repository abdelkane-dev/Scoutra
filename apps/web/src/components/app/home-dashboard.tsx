'use client';
import * as React from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import {
  Badge,
  Checkbox,
  CountryCode,
  EmptyState,
  Panel,
  PanelHeader,
  PanelTitle,
  Skeleton,
  cn,
  toast,
} from '@scoutra/ui';
import type { MessageKey } from '@scoutra/i18n';
import { useFormat, useLocale, useT } from '@/lib/i18n/client';
import { useApi } from '@/lib/use-api';
import { apiSend } from '@/lib/api';
import type {
  ApiCampaignList,
  ApiCredits,
  ApiPipeline,
  ApiReports,
  ApiSignal,
  ApiTask,
} from '@/lib/api-types';
import { AgentSteps, HBar, Sparkline } from './bits';
import { usePerm } from './app-provider';

const RUNNING = ['interpreting', 'awaiting_confirmation', 'running', 'paused'];

/** Tableau de bord : KPI (/api/reports), crédits (/api/credits), campagnes, tâches, signaux, pipeline. */
export function HomeDashboard({ suggested }: { suggested: string[] }) {
  const t = useT();
  const locale = useLocale();
  const fmt = useFormat();
  const { can } = usePerm();
  const reports = useApi<ApiReports>(can('report:read_own') ? '/api/reports?range=30d' : null);
  const credits = useApi<ApiCredits>(can('credits:read') ? '/api/credits' : null);
  const campaigns = useApi<ApiCampaignList>(can('campaign:read') ? '/api/campaigns?limit=6' : null);
  const tasks = useApi<{ items: ApiTask[] }>(
    can('task:read') ? '/api/tasks?status=open&due=today&limit=8' : null,
  );
  const signals = useApi<{ items: ApiSignal[] }>(
    can('signal:read') ? '/api/signals?days=30&limit=4' : null,
  );
  const pipeline = useApi<ApiPipeline>(can('pipeline:read') ? '/api/pipeline?perStage=1' : null);

  const r = reports.data;
  const sent = r?.channels.reduce((a, c) => a + c.sent, 0) ?? 0;
  const replied = r?.channels.reduce((a, c) => a + c.replied, 0) ?? 0;
  const delivered = r?.weekly.reduce((a, w) => a + w.delivered, 0) ?? 0;
  const meetings = r?.weekly.reduce((a, w) => a + w.meetings, 0) ?? 0;
  const won = r?.funnel.find((f) => f.stage === 'won')?.n ?? 0;
  const kpis = [
    {
      label: t('home.kpi.delivered'),
      value: fmt.n(delivered),
      spark: r?.weekly.map((w) => w.delivered),
    },
    {
      label: t('home.kpi.replyRate'),
      value: sent ? fmt.pct(replied / sent) : '—',
      spark: undefined,
    },
    {
      label: t('home.kpi.meetings'),
      value: fmt.n(meetings),
      spark: r?.weekly.map((w) => w.meetings),
    },
    { label: t('home.kpi.won'), value: fmt.n(won), spark: undefined },
    {
      label: t('home.kpi.credits'),
      value:
        credits.data?.mode === 'license'
          ? '—'
          : credits.data?.balance !== undefined
            ? fmt.n(credits.data.balance)
            : '…',
      sub: credits.data?.plan
        ? t('home.kpi.ofTotal', { total: fmt.n(credits.data.plan.monthlyCredits) })
        : undefined,
    },
  ];
  const running = campaigns.data?.items.filter((c) => RUNNING.includes(c.status)) ?? [];
  const recent = campaigns.data?.items ?? [];
  const stages = pipeline.data?.stages.filter((s) => s.kind !== 'lost') ?? [];
  const maxStage = Math.max(1, ...stages.map((s) => s.count));
  const openValue =
    pipeline.data?.stages.filter((s) => s.kind === 'open').reduce((a, s) => a + s.value, 0) ?? 0;
  const loadingBox = (
    <div className="grid gap-2 p-4" aria-busy="true">
      <Skeleton className="h-3 w-2/3" />
      <Skeleton className="h-3 w-1/2" />
      <Skeleton className="h-3 w-3/5" />
    </div>
  );

  return (
    <>
      <section
        aria-label={t('home.kpi.label')}
        className="grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-line [gap:1px] md:grid-cols-5"
      >
        {kpis.map((k, i) => (
          <div
            key={k.label}
            className={cn(
              'flex flex-col justify-between gap-2 bg-surface px-4 py-3.5',
              i === 4 && 'col-span-2 md:col-span-1',
            )}
          >
            <p className="text-label-13 text-ink-3">{k.label}</p>
            <div className="flex items-end justify-between gap-2">
              <p className="text-[26px] font-semibold leading-8 tracking-[-0.02em] [font-stretch:106%] tnum">
                {reports.loading && i < 4 ? '…' : k.value}
              </p>
              {k.spark && k.spark.length > 1 && k.spark.some(Boolean) ? (
                <Sparkline values={k.spark} />
              ) : null}
            </div>
            <p className="text-label-12 font-normal text-ink-3 tnum">
              {'sub' in k && k.sub ? k.sub : t('insight.analytics.d30')}
            </p>
          </div>
        ))}
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid min-w-0 content-start gap-4">
          <Panel aria-labelledby="h-running">
            <PanelHeader>
              <PanelTitle id="h-running">{t('home.running')}</PanelTitle>
              <Badge className="tnum">{running.length}</Badge>
              <Link href="/campaigns" className="ml-auto text-label-13 text-ink-3 hover:text-ink">
                {t('app.common.seeAll')}
              </Link>
            </PanelHeader>
            {campaigns.loading ? (
              loadingBox
            ) : running.length === 0 ? (
              <EmptyState
                title={t('home.runningEmpty')}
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
              />
            ) : (
              <ul className="divide-y divide-line">
                {running.map((c) => {
                  const done =
                    c.status === 'interpreting' ? 0 : c.status === 'awaiting_confirmation' ? 1 : 3;
                  return (
                    <li
                      key={c.id}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_120px_96px]"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-label-14 font-semibold">{c.name}</p>
                        <p className="truncate text-label-12 font-normal text-ink-3">
                          {t(`prospectingModels.${c.model}` as MessageKey)}
                        </p>
                      </div>
                      <AgentSteps done={done} label={t('home.progressLabel', { done })} />
                      <span className="text-label-13 text-ink-2 tnum max-sm:hidden">
                        {t('home.delivered', { n: c.counts?.delivered ?? 0 })}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel aria-labelledby="h-recent">
              <PanelHeader>
                <PanelTitle id="h-recent">{t('crm.recent')}</PanelTitle>
              </PanelHeader>
              {campaigns.loading ? (
                loadingBox
              ) : recent.length === 0 ? (
                <EmptyState title={t('crm.empty.feed')} />
              ) : (
                <ol className="px-4 py-1">
                  {recent.map((c) => (
                    <li
                      key={c.id}
                      className="grid grid-cols-[56px_minmax(0,1fr)] gap-3 border-b border-line py-2.5 last:border-0"
                    >
                      <time className="text-label-12 font-normal text-ink-3 tnum">
                        {new Date(c.createdAt).toLocaleDateString(fmt.tag, {
                          day: 'numeric',
                          month: 'short',
                        })}
                      </time>
                      <p className="text-[13px] leading-5 text-ink-2">
                        <b className="font-semibold text-ink">{c.name}</b>{' '}
                        {t('home.delivered', { n: c.counts?.delivered ?? 0 })}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </Panel>
            <Panel aria-labelledby="h-pipe">
              <PanelHeader>
                <PanelTitle id="h-pipe">{t('home.pipeline')}</PanelTitle>
                <span className="ml-auto text-label-13 text-ink-3 tnum">
                  {t('home.pipelineValue', { value: fmt.money(openValue) })}
                </span>
              </PanelHeader>
              {pipeline.loading ? (
                loadingBox
              ) : (
                <ul className="grid gap-3 px-4 py-4">
                  {stages.map((s) => (
                    <li
                      key={s.key}
                      className="grid grid-cols-[92px_minmax(0,1fr)_28px] items-center gap-3 text-[13px]"
                    >
                      <Link href="/pipeline" className="truncate text-ink-2 hover:text-ink">
                        {s.label[locale]}
                      </Link>
                      <HBar value={s.count} max={maxStage} highlight={s.kind === 'won'} />
                      <span className="text-right font-semibold tnum">{s.count}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="border-t border-line px-4 py-3">
                <p className="mb-2 text-label-13">{t('home.playbooks')}</p>
                <ul className="flex flex-wrap gap-1.5">
                  {suggested.map((m) => (
                    <li key={m}>
                      <Link
                        href={`/playbooks?model=${m}`}
                        className="inline-flex h-7 items-center gap-1 rounded-sm border border-line px-2 text-label-12 text-ink-2 hover:border-line-strong hover:text-ink"
                      >
                        {t(`prospectingModels.${m}` as MessageKey)}
                        <ArrowUpRight className="size-3" strokeWidth={1.75} aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </Panel>
          </div>
        </div>

        <div className="grid content-start gap-4">
          <Panel aria-labelledby="h-today">
            <PanelHeader>
              <PanelTitle id="h-today">{t('home.today')}</PanelTitle>
              <Link href="/tasks" className="ml-auto text-label-13 text-ink-3 hover:text-ink">
                {t('app.common.seeAll')}
              </Link>
            </PanelHeader>
            {tasks.loading ? (
              loadingBox
            ) : !tasks.data?.items.length ? (
              <EmptyState title={t('crm.empty.tasks')} />
            ) : (
              <ul className="divide-y divide-line">
                {tasks.data.items.map((task) => (
                  <li key={task.id} className="flex items-start gap-3 px-4 py-2.5">
                    <Checkbox
                      className="mt-[3px]"
                      disabled={!can('task:write')}
                      aria-label={`${t('home.markDone')} : ${task.title}`}
                      onCheckedChange={async (v) => {
                        if (v !== true) return;
                        const res = await apiSend(`/api/tasks/${task.id}`, 'PATCH', {
                          status: 'done',
                        });
                        if (!res.error) {
                          toast(t('home.taskDone'));
                          tasks.reload();
                        }
                      }}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-label-14">{task.title}</p>
                      {task.prospectName ? (
                        <p className="truncate text-label-12 font-normal text-ink-3">
                          {task.prospectName}
                        </p>
                      ) : null}
                    </div>
                    {task.dueAt ? (
                      <time
                        className={cn(
                          'shrink-0 text-label-12 tnum',
                          task.overdue ? 'text-bad' : 'text-ink-3',
                        )}
                      >
                        {new Date(task.dueAt).toLocaleTimeString(fmt.tag, {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </time>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel aria-labelledby="h-signals">
            <PanelHeader>
              <PanelTitle id="h-signals">{t('home.signals')}</PanelTitle>
              <Link href="/signals" className="ml-auto text-label-13 text-ink-3 hover:text-ink">
                {t('app.common.seeAll')}
              </Link>
            </PanelHeader>
            {signals.loading ? (
              loadingBox
            ) : !signals.data?.items.length ? (
              <EmptyState title={t('crm.empty.signals')} />
            ) : (
              <ul className="divide-y divide-line">
                {signals.data.items.map((s) => (
                  <li key={s.id} className="px-4 py-2.5">
                    <p className="flex items-center gap-2 text-label-14 font-semibold">
                      <span className="truncate">{s.prospectName}</span>
                      {s.countryCode ? <CountryCode code={s.countryCode} /> : null}
                      <span className="ml-auto shrink-0 text-label-12 font-normal text-ink-3">
                        {new Date(s.at).toLocaleDateString(fmt.tag, {
                          day: 'numeric',
                          month: 'short',
                        })}
                      </span>
                    </p>
                    <p className="text-[13px] leading-5 text-ink-2">{s.text}</p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
