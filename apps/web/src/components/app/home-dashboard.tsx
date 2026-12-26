'use client';
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowUpRight,
  CalendarClock,
  CornerDownLeft,
  Eye,
  Radio,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  Avatar,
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
import { useApp, usePerm } from './app-provider';
import { TraceIcon } from '@/components/brand/trace-icon';

const RUNNING = ['interpreting', 'awaiting_confirmation', 'running', 'paused'];

type Variant = 'owner' | 'admin' | 'manager' | 'member' | 'viewer';

function Loading() {
  return (
    <div className="grid gap-2.5 p-5" aria-busy="true">
      <Skeleton className="h-3 w-2/3" />
      <Skeleton className="h-3 w-1/2" />
      <Skeleton className="h-3 w-3/5" />
    </div>
  );
}

/** Barre « demander » : la phrase tapée ouvre la recherche pré-remplie (aucun lancement automatique). */
export function AskBar() {
  const t = useT();
  const router = useRouter();
  const [q, setQ] = React.useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        router.push(q.trim() ? `/search?q=${encodeURIComponent(q.trim())}` : '/search');
      }}
      className="group relative flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-[border-color,box-shadow] focus-within:border-ink-3 focus-within:shadow-[0_0_0_4px_var(--accent-soft)]"
    >
      <TraceIcon className="size-5 shrink-0 text-accent-text" />
      <label htmlFor="ask" className="sr-only">
        {t('ui.home.askLabel')}
      </label>
      <input
        id="ask"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t('ui.home.askPlaceholder')}
        className="min-w-0 flex-1 bg-transparent text-copy-16 text-ink outline-none placeholder:text-ink-3"
        autoComplete="off"
      />
      <button
        type="submit"
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-ink px-2.5 text-label-13 text-surface hover:bg-ink/85"
      >
        <span className="max-sm:hidden">{t('ui.home.askSubmit')}</span>
        <CornerDownLeft className="size-3.5" strokeWidth={2} aria-hidden />
      </button>
    </form>
  );
}

/** Rangée de chiffres reliés par des filets (pas de cartes séparées). */
function StatStrip({
  items,
  label,
}: {
  label: string;
  items: { label: string; value: string; note: string; spark?: number[] }[];
}) {
  return (
    <section
      aria-label={label}
      className="grid grid-cols-2 overflow-hidden rounded-xl border border-line bg-line [gap:1px] lg:grid-cols-4"
    >
      {items.map((k) => (
        <div key={k.label} className="grid content-between gap-4 bg-surface px-5 py-4">
          <p className="text-label-13 font-normal text-ink-2">{k.label}</p>
          <div className="flex items-end justify-between gap-3">
            <p className="t-figure">{k.value}</p>
            {k.spark && k.spark.length > 1 && k.spark.some(Boolean) ? (
              <Sparkline values={k.spark} className="mb-1" />
            ) : null}
          </div>
          <p className="text-label-12 font-normal text-ink-3">{k.note}</p>
        </div>
      ))}
    </section>
  );
}

interface AttentionItem {
  id: string;
  kind: 'campaign' | 'task' | 'signal';
  title: string;
  detail: string;
  href: string;
  at?: string;
  done?: number;
  overdue?: boolean;
  task?: ApiTask;
  countryCode?: string | null;
}

const KIND_ICON = { campaign: TraceIcon, task: CalendarClock, signal: Radio } as const;

/** File d'attention : ce qui mérite d'être traité maintenant, classé (agents en cours, relances, signaux). */
function AttentionList({
  items,
  loading,
  onTaskDone,
  canWriteTasks,
}: {
  items: AttentionItem[];
  loading: boolean;
  onTaskDone: (task: ApiTask) => void;
  canWriteTasks: boolean;
}) {
  const t = useT();
  const fmt = useFormat();
  const { can } = usePerm();
  return (
    <Panel aria-labelledby="h-attention" className="overflow-hidden">
      <PanelHeader className="min-h-[56px] px-5">
        <PanelTitle id="h-attention">{t('ui.home.attention')}</PanelTitle>
        <span className="text-label-12 font-normal text-ink-3">{t('ui.home.attentionHint')}</span>
      </PanelHeader>
      {loading ? (
        <Loading />
      ) : items.length === 0 ? (
        <EmptyState
          art="trace"
          title={t('ui.home.attentionEmpty')}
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
          {t('ui.home.attentionEmptyBody')}
        </EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((it) => {
            const Icon = KIND_ICON[it.kind];
            return (
              <li
                key={`${it.kind}-${it.id}`}
                className="group grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-x-3 px-5 py-3 hover:bg-canvas"
              >
                {it.kind === 'task' && it.task ? (
                  <Checkbox
                    className="justify-self-center"
                    disabled={!canWriteTasks}
                    aria-label={`${t('home.markDone')} : ${it.title}`}
                    onCheckedChange={(v) => v === true && onTaskDone(it.task!)}
                  />
                ) : (
                  <span
                    className={cn(
                      'grid size-7 place-items-center rounded-md bg-sunken text-ink-2',
                      it.kind === 'campaign' && 'bg-accent-soft text-accent-text',
                    )}
                  >
                    <Icon className="size-3.5" strokeWidth={2} />
                  </span>
                )}
                <Link href={it.href} className="min-w-0">
                  <p className="flex items-center gap-2 truncate text-label-14 text-ink group-hover:underline group-hover:decoration-line-strong group-hover:underline-offset-4">
                    <span className="truncate">{it.title}</span>
                    {it.countryCode ? <CountryCode code={it.countryCode} /> : null}
                  </p>
                  <p className="truncate text-label-12 font-normal text-ink-3">{it.detail}</p>
                </Link>
                <span className="flex items-center gap-3">
                  {it.kind === 'campaign' ? (
                    <AgentSteps
                      done={it.done ?? 0}
                      label={t('home.progressLabel', { done: it.done ?? 0 })}
                    />
                  ) : null}
                  {it.at ? (
                    <time
                      className={cn(
                        'text-label-12 tnum',
                        it.overdue ? 'text-bad' : 'font-normal text-ink-3',
                      )}
                    >
                      {it.kind === 'task'
                        ? new Date(it.at).toLocaleTimeString(fmt.tag, {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : new Date(it.at).toLocaleDateString(fmt.tag, {
                            day: 'numeric',
                            month: 'short',
                          })}
                    </time>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function PipelineMini({ pipeline, loading }: { pipeline?: ApiPipeline | null; loading: boolean }) {
  const t = useT();
  const locale = useLocale();
  const fmt = useFormat();
  const stages = pipeline?.stages.filter((s) => s.kind !== 'lost') ?? [];
  const maxStage = Math.max(1, ...stages.map((s) => s.count));
  const openValue =
    pipeline?.stages.filter((s) => s.kind === 'open').reduce((a, s) => a + s.value, 0) ?? 0;
  return (
    <Panel aria-labelledby="h-pipe">
      <PanelHeader className="px-5">
        <PanelTitle id="h-pipe">{t('home.pipeline')}</PanelTitle>
        <Link href="/pipeline" className="ml-auto text-label-12 text-ink-3 hover:text-ink">
          {t('app.common.seeAll')}
        </Link>
      </PanelHeader>
      {loading ? (
        <Loading />
      ) : (
        <div className="grid gap-4 px-5 py-4">
          <p>
            <span className="t-figure">{fmt.money(openValue)}</span>
            <span className="ml-2 text-label-12 font-normal text-ink-3">
              {t('ui.home.openValue')}
            </span>
          </p>
          <ul className="grid gap-2.5">
            {stages.map((s) => (
              <li
                key={s.key}
                className="grid grid-cols-[96px_minmax(0,1fr)_32px] items-center gap-3 text-label-13 font-normal"
              >
                <span className="truncate text-ink-2">{s.label[locale]}</span>
                <HBar value={s.count} max={maxStage} highlight={s.kind === 'won'} />
                <span className="text-right text-ink tnum">{s.count}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

function TeamBoard({ reports, loading }: { reports?: ApiReports | null; loading: boolean }) {
  const t = useT();
  const fmt = useFormat();
  const members = [...(reports?.members ?? [])].sort((a, b) => b.meetings - a.meetings).slice(0, 6);
  return (
    <Panel aria-labelledby="h-team">
      <PanelHeader className="px-5">
        <Users className="size-4 text-ink-3" strokeWidth={1.75} aria-hidden />
        <PanelTitle id="h-team">{t('ui.home.team')}</PanelTitle>
        <Link href="/analytics" className="ml-auto text-label-12 text-ink-3 hover:text-ink">
          {t('app.common.seeAll')}
        </Link>
      </PanelHeader>
      {loading ? (
        <Loading />
      ) : members.length === 0 ? (
        <p className="px-5 py-6 text-copy-14 text-ink-3">{t('ui.home.teamEmpty')}</p>
      ) : (
        <table className="w-full text-label-13">
          <thead>
            <tr className="text-left text-label-12 text-ink-3">
              <th className="px-5 py-2 font-normal">{t('ui.home.member')}</th>
              <th className="px-2 py-2 text-right font-normal">{t('home.kpi.delivered')}</th>
              <th className="px-5 py-2 text-right font-normal">{t('home.kpi.meetings')}</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.userId} className="border-t border-line">
                <td className="px-5 py-2.5">
                  <span className="flex items-center gap-2">
                    <Avatar name={m.name} size="sm" />
                    <span className="truncate">{m.name}</span>
                  </span>
                </td>
                <td className="px-2 py-2.5 text-right tnum">{fmt.n(m.prospects)}</td>
                <td className="px-5 py-2.5 text-right tnum">{fmt.n(m.meetings)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

function OrgHealth({ credits }: { credits?: ApiCredits | null }) {
  const t = useT();
  const fmt = useFormat();
  const app = useApp();
  const rows: { label: string; value: string; ok: boolean; href: string }[] = [
    {
      label: t('ui.home.health2fa'),
      value: app.user.twoFactorEnabled ? t('ui.home.on') : t('ui.home.off'),
      ok: app.user.twoFactorEnabled,
      href: '/settings/security',
    },
    {
      label: t('ui.home.healthProfile'),
      value: app.org.onboardingComplete ? t('ui.home.complete') : t('ui.home.incomplete'),
      ok: app.org.onboardingComplete,
      href: '/settings/organization',
    },
  ];
  if (app.mode === 'license')
    rows.push({
      label: t('ui.home.healthLicense'),
      value: app.org.license.status,
      ok: app.org.license.status === 'valid',
      href: '/settings/license',
    });
  else if (credits?.balance !== undefined)
    rows.push({
      label: t('home.kpi.credits'),
      value: fmt.n(credits.balance),
      ok: credits.balance > 0,
      href: '/settings/billing',
    });
  return (
    <Panel aria-labelledby="h-health">
      <PanelHeader className="px-5">
        <ShieldCheck className="size-4 text-ink-3" strokeWidth={1.75} aria-hidden />
        <PanelTitle id="h-health">{t('ui.home.health')}</PanelTitle>
      </PanelHeader>
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.label}>
            <Link
              href={r.href}
              className="flex items-center gap-3 px-5 py-2.5 text-label-13 font-normal hover:bg-canvas"
            >
              <span
                className={cn('size-1.5 rounded-full', r.ok ? 'bg-ok' : 'bg-warn')}
                aria-hidden
              />
              <span className="text-ink-2">{r.label}</span>
              <span className={cn('ml-auto', r.ok ? 'text-ink' : 'text-warn')}>{r.value}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Playbooks({ suggested }: { suggested: string[] }) {
  const t = useT();
  if (!suggested.length) return null;
  return (
    <Panel aria-labelledby="h-play">
      <PanelHeader className="px-5">
        <PanelTitle id="h-play">{t('home.playbooks')}</PanelTitle>
      </PanelHeader>
      <ul className="divide-y divide-line">
        {suggested.map((m) => (
          <li key={m}>
            <Link
              href={`/playbooks?model=${m}`}
              className="flex items-center gap-2 px-5 py-2.5 text-label-13 font-normal text-ink-2 hover:bg-canvas hover:text-ink"
            >
              {t(`prospectingModels.${m}` as MessageKey)}
              <ArrowUpRight
                className="ml-auto size-3.5 text-ink-3"
                strokeWidth={1.75}
                aria-hidden
              />
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/**
 * Accueil par rôle (permissions effectives de getAppContext) :
 * propriétaire/admin = cockpit de l'organisation, manager = équipe, membre = ma journée,
 * lecture seule = synthèse sans action. Le rôle facturation a sa propre page (BillingHome).
 */
export function HomeDashboard({ suggested }: { suggested: string[] }) {
  const t = useT();
  const fmt = useFormat();
  const app = useApp();
  const { can } = usePerm();
  const variant = app.org.role as Variant;
  const reports = useApi<ApiReports>(can('report:read_own') ? '/api/reports?range=30d' : null);
  const credits = useApi<ApiCredits>(can('credits:read') ? '/api/credits' : null);
  const campaigns = useApi<ApiCampaignList>(can('campaign:read') ? '/api/campaigns?limit=8' : null);
  const tasks = useApi<{ items: ApiTask[] }>(
    can('task:read') ? '/api/tasks?status=open&due=today&limit=8' : null,
  );
  const signals = useApi<{ items: ApiSignal[] }>(
    can('signal:read') ? '/api/signals?days=30&limit=5' : null,
  );
  const pipeline = useApi<ApiPipeline>(can('pipeline:read') ? '/api/pipeline?perStage=1' : null);

  const r = reports.data ?? undefined;
  const sent = r?.channels.reduce((a, c) => a + c.sent, 0) ?? 0;
  const replied = r?.channels.reduce((a, c) => a + c.replied, 0) ?? 0;
  const delivered = r?.weekly.reduce((a, w) => a + w.delivered, 0) ?? 0;
  const meetings = r?.weekly.reduce((a, w) => a + w.meetings, 0) ?? 0;
  const won = r?.funnel.find((f) => f.stage === 'won')?.n ?? 0;
  const scopeNote = t(r?.scope === 'own' ? 'ui.home.scopeOwn' : 'ui.home.scopeTeam');
  const dash = reports.loading ? '…' : null;
  const stats = [
    {
      label: t('home.kpi.delivered'),
      value: dash ?? fmt.n(delivered),
      note: scopeNote,
      spark: r?.weekly.map((w) => w.delivered),
    },
    {
      label: t('home.kpi.replyRate'),
      value: dash ?? (sent ? fmt.pct(replied / sent) : '—'),
      note: t('ui.home.repliesOf', { n: fmt.n(replied), total: fmt.n(sent) }),
    },
    {
      label: t('home.kpi.meetings'),
      value: dash ?? fmt.n(meetings),
      note: scopeNote,
      spark: r?.weekly.map((w) => w.meetings),
    },
    variant === 'member' || variant === 'viewer' || app.mode === 'license'
      ? { label: t('home.kpi.won'), value: dash ?? fmt.n(won), note: scopeNote }
      : {
          label: t('home.kpi.credits'),
          value: credits.data?.balance !== undefined ? fmt.n(credits.data.balance) : '…',
          note:
            credits.data?.balance === 0 && !credits.data.buckets?.length
              ? t('ui.shell.trialHint')
              : credits.data?.plan
                ? t('home.kpi.ofTotal', { total: fmt.n(credits.data.plan.monthlyCredits) })
                : t('ui.home.creditsNote'),
        },
  ];

  const attention: AttentionItem[] = [
    ...(campaigns.data?.items ?? [])
      .filter((c) => RUNNING.includes(c.status))
      .map<AttentionItem>((c) => ({
        id: c.id,
        kind: 'campaign',
        title: c.name,
        detail: `${t(`prospectingModels.${c.model}` as MessageKey)} · ${t('home.delivered', { n: c.counts?.delivered ?? 0 })}`,
        href: '/campaigns',
        done: c.status === 'interpreting' ? 0 : c.status === 'awaiting_confirmation' ? 1 : 3,
      })),
    ...(tasks.data?.items ?? []).map<AttentionItem>((task) => ({
      id: task.id,
      kind: 'task',
      title: task.title,
      detail: task.prospectName ?? t('ui.home.taskKind'),
      href: '/tasks',
      at: task.dueAt ?? undefined,
      overdue: task.overdue,
      task,
    })),
    ...(signals.data?.items ?? []).map<AttentionItem>((s) => ({
      id: s.id,
      kind: 'signal',
      title: s.prospectName,
      detail: s.text,
      href: '/signals',
      at: s.at,
      countryCode: s.countryCode,
    })),
  ];
  const loadingAttention = campaigns.loading || tasks.loading || signals.loading;

  const onTaskDone = async (task: ApiTask) => {
    const res = await apiSend(`/api/tasks/${task.id}`, 'PATCH', { status: 'done' });
    if (!res.error) {
      toast(t('home.taskDone'));
      tasks.reload();
    }
  };

  const side =
    variant === 'owner' || variant === 'admin' ? (
      <>
        <OrgHealth credits={credits.data} />
        <PipelineMini pipeline={pipeline.data} loading={pipeline.loading} />
      </>
    ) : variant === 'manager' ? (
      <>
        <TeamBoard reports={r} loading={reports.loading} />
        <PipelineMini pipeline={pipeline.data} loading={pipeline.loading} />
      </>
    ) : variant === 'viewer' ? (
      <PipelineMini pipeline={pipeline.data} loading={pipeline.loading} />
    ) : (
      <>
        <PipelineMini pipeline={pipeline.data} loading={pipeline.loading} />
        <Playbooks suggested={suggested} />
      </>
    );

  return (
    <>
      {variant === 'viewer' ? (
        <p className="flex items-center gap-2 rounded-lg border border-line bg-surface px-4 py-3 text-label-13 font-normal text-ink-2">
          <Eye className="size-4 text-ink-3" strokeWidth={1.75} aria-hidden />
          {t('ui.home.viewerNote')}
        </p>
      ) : can('campaign:write') ? (
        <AskBar />
      ) : null}
      <StatStrip label={t('home.kpi.label')} items={stats} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="grid min-w-0 content-start gap-5">
          <AttentionList
            items={attention}
            loading={loadingAttention}
            onTaskDone={onTaskDone}
            canWriteTasks={can('task:write')}
          />
          {variant === 'owner' || variant === 'admin' ? (
            <TeamBoard reports={r} loading={reports.loading} />
          ) : null}
        </div>
        <div className="grid min-w-0 content-start gap-5">{side}</div>
      </div>
    </>
  );
}

/** Accueil du rôle facturation : crédits et formule, aucune donnée de prospection. */
export function BillingHome() {
  const t = useT();
  const fmt = useFormat();
  const credits = useApi<ApiCredits>('/api/credits');
  const c = credits.data;
  const total = Math.max(c?.plan?.monthlyCredits ?? 0, c?.balance ?? 0, 1);
  const ratio = c?.balance !== undefined ? Math.min(1, c.balance / total) : 0;
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      <Panel aria-labelledby="h-credits" className="p-6">
        <PanelTitle id="h-credits" className="mb-6">
          {t('home.billingTitle')}
        </PanelTitle>
        {credits.loading ? (
          <Loading />
        ) : c?.mode === 'license' ? (
          <p className="text-copy-14 text-ink-2">{t('ui.home.licenseNoCredits')}</p>
        ) : (
          <div className="grid gap-4">
            <p>
              <span className="t-figure">{fmt.n(c?.balance ?? 0)}</span>
              <span className="ml-2 text-label-13 font-normal text-ink-3">
                {t('home.kpi.ofTotal', { total: fmt.n(total) })}
              </span>
            </p>
            <span className="relative block h-2 overflow-hidden rounded-full bg-sunken" aria-hidden>
              <span
                className="absolute inset-y-0 left-0 w-full origin-left rounded-full bg-ink"
                style={{ transform: `scaleX(${ratio})` }}
              />
            </span>
            {c?.buckets?.length ? (
              <ul className="divide-y divide-line rounded-lg border border-line">
                {c.buckets.map((b, i) => (
                  <li
                    key={i}
                    className="flex justify-between px-4 py-2.5 text-label-13 font-normal"
                  >
                    <span className="text-ink-2">{b.origin}</span>
                    <span className="tnum">
                      {fmt.n(b.remaining)} ·{' '}
                      {new Date(b.expiresAt).toLocaleDateString(fmt.tag, {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        )}
      </Panel>
      <Panel className="grid content-start gap-3 p-6">
        <p className="text-copy-14 text-ink-2">{t('home.billingLede')}</p>
        <Link
          href="/settings/billing"
          className="inline-flex h-9 w-fit items-center rounded-md bg-ink px-3 text-label-14 text-surface hover:bg-ink/85"
        >
          {t('home.openBilling')}
        </Link>
      </Panel>
    </div>
  );
}
