'use client';
import * as React from 'react';
import Link from 'next/link';
import {
  Play,
  Pause,
  Plus,
  Mail,
  Phone,
  MessageCircle,
  CalendarClock,
  ArrowLeft,
  Copy,
  Zap,
  Trash2,
  ExternalLink,
  Send,
  Eye,
} from 'lucide-react';
import {
  Badge,
  Button,
  Checkbox,
  CountryCode,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  Label,
  Panel,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SkeletonRows,
  Status,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  Tooltip,
  cn,
  toast,
} from '@scoutra/ui';
import type { MessageKey } from '@scoutra/i18n';
import { useFormat, useLocale, useT } from '@/lib/i18n/client';
import { apiSend } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import { safeHref } from '@/lib/safe-url';
import { useMembers, useSequences, useStages } from '@/lib/use-refs';
import type { ApiCampaign, ApiCampaignList, ApiCredits, ApiSignal, ApiTask } from '@/lib/api-types';
import { DataTable, type Column } from './data-table';
import { ProspectPanel } from './prospect-panel';
import { usePerm } from './app-provider';

const SIGNAL_KEYS = [
  'new_company',
  'new_domain',
  'hiring',
  'funding',
  'public_request',
  'new_location',
  'no_website',
  'outdated_website',
  'recent_reviews',
  'public_tender',
  'insolvency',
  'leadership_change',
  'product_launch',
  'event_participation',
  'active_listing',
] as const;

function Loading({ error, reload }: { error: unknown; reload: () => void }) {
  const t = useT();
  return (
    <Panel>
      {error ? (
        <EmptyState
          art="none"
          title={t('crm.loadError')}
          action={<Button onClick={reload}>{t('crm.retry')}</Button>}
        />
      ) : (
        <SkeletonRows rows={5} />
      )}
    </Panel>
  );
}
const err = (t: ReturnType<typeof useT>, e: { message?: string } | null) =>
  toast(e?.message || t('auth.errors.unknown'));
const dt = (tag: string, iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString(tag, { day: 'numeric', month: 'short' }) : '—';

/* ---------------- Recherches enregistrées ---------------- */
interface Saved {
  id: string;
  name: string;
  filters: { q?: string; countries?: string[]; minScore?: number };
  alert: boolean;
  results: number;
  fresh: number;
  lastSeenAt: string | null;
  createdAt: string;
}
export function SavedSearchesView() {
  const t = useT();
  const fmt = useFormat();
  const { can } = usePerm();
  // Créer, modifier, supprimer exige prospect:write (lecture seule : consulter et marquer comme vue).
  const canWrite = can('prospect:write');
  const saved = useApi<{ items: Saved[] }>('/api/saved-searches');
  const [create, setCreate] = React.useState(false);
  const patch = async (id: string, body: Record<string, unknown>, ok: string) => {
    const r = await apiSend(`/api/saved-searches/${id}`, 'PATCH', body);
    if (r.error) return err(t, r.error);
    toast(ok);
    saved.reload();
  };
  const cols: Column<Saved>[] = [
    {
      id: 'name',
      header: t('work.saved.colName'),
      primary: true,
      sortValue: (s) => s.name,
      cell: (s) => (
        <span className="block min-w-0">
          <b className="block truncate font-semibold">{s.name}</b>
          <span className="block truncate text-label-12 font-normal text-ink-3">
            {[s.filters.q, s.filters.minScore ? `≥ ${s.filters.minScore}` : '']
              .filter(Boolean)
              .join(', ')}
          </span>
        </span>
      ),
    },
    {
      id: 'cc',
      header: t('work.saved.colCountries'),
      cell: (s) => (
        <span className="inline-flex gap-1">
          {(s.filters.countries ?? []).map((c) => (
            <CountryCode key={c} code={c} />
          ))}
        </span>
      ),
      mobileHidden: true,
    },
    {
      id: 'results',
      header: t('work.saved.colResults'),
      align: 'right',
      sortValue: (s) => s.results,
      cell: (s) => s.results,
    },
    {
      id: 'fresh',
      header: t('work.saved.colFresh'),
      align: 'right',
      sortValue: (s) => s.fresh,
      cell: (s) =>
        s.fresh ? (
          <Badge tone="accent">{t('work.saved.fresh', { n: s.fresh })}</Badge>
        ) : (
          <span className="text-ink-3">—</span>
        ),
    },
    {
      id: 'seen',
      header: t('work.saved.colLast'),
      cell: (s) => <span className="text-ink-3">{dt(fmt.tag, s.lastSeenAt)}</span>,
      mobileHidden: true,
    },
    {
      id: 'alert',
      header: t('work.saved.colAlert'),
      cell: (s) => (
        <span onClick={(e) => e.stopPropagation()} className="inline-flex">
          <Switch
            checked={s.alert}
            disabled={!canWrite}
            aria-label={`${t('work.saved.colAlert')} : ${s.name}`}
            onCheckedChange={(v) =>
              void patch(s.id, { alert: v }, v ? t('work.saved.alertOn') : t('work.saved.alertOff'))
            }
          />
        </span>
      ),
    },
    {
      id: 'act',
      header: '',
      cell: (s) => (
        <span className="inline-flex gap-1">
          {s.fresh ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void patch(s.id, { markSeen: true }, t('crm.markSeen'))}
            >
              <Eye aria-hidden strokeWidth={1.75} />
              <span className="max-lg:sr-only">{t('crm.markSeen')}</span>
            </Button>
          ) : null}
          {canWrite ? (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`${t('app.common.delete')} : ${s.name}`}
              onClick={async () => {
                await apiSend(`/api/saved-searches/${s.id}`, 'DELETE');
                saved.reload();
              }}
            >
              <Trash2 aria-hidden strokeWidth={1.75} />
            </Button>
          ) : null}
        </span>
      ),
    },
  ];
  if (saved.loading || saved.error) return <Loading error={saved.error} reload={saved.reload} />;
  return (
    <>
      {canWrite ? (
        <div className="flex justify-end">
          <Button variant="primary" onClick={() => setCreate(true)}>
            <Plus aria-hidden strokeWidth={1.75} />
            {t('crm.newSaved')}
          </Button>
        </div>
      ) : null}
      {saved.data?.items.length ? (
        <DataTable
          rows={saved.data.items}
          columns={cols}
          getId={(s) => s.id}
          getLabel={(s) => s.name}
          searchText={(s) => s.name}
          caption={t('work.saved.title')}
        />
      ) : (
        <Panel>
          <EmptyState art="search" title={t('crm.empty.saved')}>
            {t('crm.empty.savedBody')}
          </EmptyState>
        </Panel>
      )}
      <Dialog open={create} onOpenChange={setCreate}>
        <DialogContent closeLabel={t('app.common.close')}>
          <DialogHeader>
            <DialogTitle>{t('crm.newSaved')}</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const min = Number(f.get('min') || 0);
              const r = await apiSend('/api/saved-searches', 'POST', {
                name: String(f.get('name')),
                alert: true,
                filters: { q: String(f.get('q') || '') || undefined, minScore: min || undefined },
              });
              if (r.error) return err(t, r.error);
              setCreate(false);
              toast(t('crm.saved'));
              saved.reload();
            }}
          >
            <Field id="ss-name" label={t('crm.savedName')}>
              <Input name="name" required maxLength={80} />
            </Field>
            <Field id="ss-q" label={t('crm.savedQuery')}>
              <Input name="q" maxLength={120} />
            </Field>
            <Field id="ss-min" label={t('crm.savedMinScore')}>
              <Input name="min" type="number" min={0} max={100} />
            </Field>
            <DialogFooter>
              <Button type="submit" variant="primary">
                {t('app.common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {can('campaign:write') ? null : null}
    </>
  );
}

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
  return (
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
  );
}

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

/* ---------------- Automatisations ---------------- */
interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  trigger: 'delivered' | 'score_above' | 'signal' | 'replied' | 'stage_changed';
  triggerArg: string;
  action: 'assign' | 'create_task' | 'move_stage' | 'notify';
  actionArg: string;
  runs: number;
  lastRunAt: string | null;
}
export function AutomationsView() {
  const t = useT();
  const locale = useLocale();
  const fmt = useFormat();
  const { can } = usePerm();
  const manage = can('automation:manage');
  const rules = useApi<{ items: Rule[] }>('/api/automations');
  const stages = useStages();
  const members = useMembers(manage);
  const [builder, setBuilder] = React.useState(false);
  const [trigger, setTrigger] = React.useState<Rule['trigger']>('replied');
  const [action, setAction] = React.useState<Rule['action']>('create_task');
  const argLabel = (kind: string, v: string) => {
    if (!v) return '';
    if (kind === 'stage_changed' || kind === 'move_stage')
      return stages.find((s) => s.key === v)?.label[locale] ?? v;
    if (kind === 'assign' || kind === 'notify')
      return v === 'owner'
        ? t('crm.owner').toLowerCase()
        : (members.find((m) => m.userId === v)?.name ?? v);
    if (kind === 'signal') return t(`work.signalNames.${v}` as MessageKey);
    return v;
  };
  const save = async (r: Rule, body: Partial<Rule>) => {
    const res = await apiSend(`/api/automations/${r.id}`, 'PUT', {
      name: r.name,
      enabled: r.enabled,
      trigger: r.trigger,
      triggerArg: r.triggerArg,
      action: r.action,
      actionArg: r.actionArg,
      ...body,
    });
    if (res.error) return err(t, res.error);
    rules.reload();
  };
  if (rules.loading || rules.error) return <Loading error={rules.error} reload={rules.reload} />;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        {!manage ? (
          <p className="text-label-13 font-normal text-ink-3">{t('work.automations.readOnly')}</p>
        ) : null}
        <span className="flex-1" />
        {manage ? (
          <Button variant="primary" onClick={() => setBuilder(true)}>
            <Plus aria-hidden strokeWidth={1.75} />
            {t('work.automations.newRule')}
          </Button>
        ) : null}
      </div>
      {!rules.data?.items.length ? (
        <Panel>
          <EmptyState art="flow" title={t('crm.empty.automations')}>
            {t('crm.empty.automationsBody')}
          </EmptyState>
        </Panel>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
          {rules.data.items.map((r) => (
            <li
              key={r.id}
              className={cn(
                'grid items-center gap-x-4 gap-y-2 px-4 py-3.5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_160px_auto_auto]',
                !r.enabled && 'opacity-60',
              )}
            >
              <p className="flex items-center gap-2 text-copy-14">
                <Zap className="size-4 shrink-0 text-ink-3" strokeWidth={1.75} aria-hidden />
                <span className="text-label-12 text-ink-3">{t('work.automations.when')}</span>
                <b className="font-semibold">
                  {t(`crm.trigger.${r.trigger}`, { arg: argLabel(r.trigger, r.triggerArg) })}
                </b>
              </p>
              <p className="flex items-center gap-2 text-copy-14">
                <span className="text-label-12 text-ink-3">{t('work.automations.then')}</span>
                {t(`crm.action.${r.action}`, { arg: argLabel(r.action, r.actionArg) })}
              </p>
              <p className="text-label-12 font-normal text-ink-3 tnum">
                {t('work.automations.runs', { n: r.runs })}
                <br />
                {r.lastRunAt ? t('work.automations.last', { when: dt(fmt.tag, r.lastRunAt) }) : ''}
              </p>
              <Switch
                checked={r.enabled}
                disabled={!manage}
                aria-label={r.name}
                onCheckedChange={(v) => void save(r, { enabled: v })}
              />
              {manage ? (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`${t('app.common.delete')} : ${r.name}`}
                  onClick={async () => {
                    await apiSend(`/api/automations/${r.id}`, 'DELETE');
                    toast(t('crm.ruleDeleted'));
                    rules.reload();
                  }}
                >
                  <Trash2 aria-hidden strokeWidth={1.75} />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <Dialog open={builder} onOpenChange={setBuilder}>
        <DialogContent closeLabel={t('app.common.close')}>
          <DialogHeader>
            <DialogTitle>{t('work.automations.builderTitle')}</DialogTitle>
            <DialogDescription>{t('work.automations.builderLede')}</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const res = await apiSend('/api/automations', 'POST', {
                name: String(f.get('name')),
                enabled: true,
                trigger,
                triggerArg: String(f.get('targ') ?? ''),
                action,
                actionArg: String(f.get('aarg') ?? ''),
              });
              if (res.error) return err(t, res.error);
              setBuilder(false);
              toast(t('work.automations.created'));
              rules.reload();
            }}
          >
            <Field id="r-name" label={t('crm.ruleName')}>
              <Input name="name" required maxLength={80} />
            </Field>
            <div className="grid gap-1.5">
              <Label htmlFor="trg">{t('work.automations.triggerLabel')}</Label>
              <Select value={trigger} onValueChange={(v) => setTrigger(v as Rule['trigger'])}>
                <SelectTrigger id="trg">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(
                    ['delivered', 'score_above', 'signal', 'replied', 'stage_changed'] as const
                  ).map((k) => (
                    <SelectItem key={k} value={k}>
                      {t(`crm.trigger.${k}`, { arg: '…' })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {trigger === 'score_above' ? (
                <Input
                  name="targ"
                  type="number"
                  min={0}
                  max={100}
                  defaultValue={80}
                  aria-label={t('crm.triggerArg')}
                />
              ) : null}
              {trigger === 'signal' ? (
                <select
                  name="targ"
                  className="h-9 rounded-sm border border-line-strong bg-surface px-2"
                  aria-label={t('crm.triggerArg')}
                >
                  {SIGNAL_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {t(`work.signalNames.${k}` as MessageKey)}
                    </option>
                  ))}
                </select>
              ) : null}
              {trigger === 'stage_changed' ? (
                <select
                  name="targ"
                  className="h-9 rounded-sm border border-line-strong bg-surface px-2"
                  aria-label={t('crm.triggerArg')}
                >
                  <option value="">{t('app.common.all')}</option>
                  {stages.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label[locale]}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="act">{t('work.automations.actionLabel')}</Label>
              <Select value={action} onValueChange={(v) => setAction(v as Rule['action'])}>
                <SelectTrigger id="act">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(['assign', 'create_task', 'move_stage', 'notify'] as const).map((k) => (
                    <SelectItem key={k} value={k}>
                      {t(`crm.action.${k}`, { arg: '…' })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {action === 'create_task' ? (
                <Input
                  name="aarg"
                  required
                  maxLength={120}
                  aria-label={t('crm.actionArg')}
                  placeholder={t('work.tasks.taskTitle')}
                />
              ) : null}
              {action === 'move_stage' ? (
                <select
                  name="aarg"
                  className="h-9 rounded-sm border border-line-strong bg-surface px-2"
                  aria-label={t('crm.actionArg')}
                >
                  {stages.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label[locale]}
                    </option>
                  ))}
                </select>
              ) : null}
              {action === 'assign' || action === 'notify' ? (
                <select
                  name="aarg"
                  className="h-9 rounded-sm border border-line-strong bg-surface px-2"
                  aria-label={t('crm.actionArg')}
                >
                  {action === 'notify' ? <option value="owner">{t('crm.owner')}</option> : null}
                  {members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
            <DialogFooter>
              <Button variant="ghost" type="button" onClick={() => setBuilder(false)}>
                {t('app.common.cancel')}
              </Button>
              <Button variant="primary" type="submit">
                {t('app.common.create')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* ---------------- Messages (boîte unifiée) ---------------- */
interface Thread {
  prospectId: string;
  prospectName: string;
  countryCode: string | null;
  channel: string;
  lastAt: string;
  subject: string | null;
  preview: string;
  awaitingAction: boolean;
  items: {
    from: 'me' | 'them';
    kind: 'draft' | 'sent' | 'reply';
    body: string;
    subject: string | null;
    channel: string;
    status?: string;
    messageId?: string;
    at: string;
  }[];
}
const chIcon: Record<string, typeof Mail> = { email: Mail, whatsapp: MessageCircle, phone: Phone };
export function InboxView() {
  const t = useT();
  const fmt = useFormat();
  const { can } = usePerm();
  const [folder, setFolder] = React.useState<'all' | 'to_send' | 'sent_manually' | 'replied'>(
    'all',
  );
  const threads = useApi<{ items: Thread[] }>(
    `/api/inbox/threads?limit=50${folder === 'all' ? '' : `&status=${folder}`}`,
  );
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [reply, setReply] = React.useState('');
  const [panel, setPanel] = React.useState<string | null>(null);
  const list = threads.data?.items ?? [];
  const active = list.find((x) => x.prospectId === activeId) ?? list[0] ?? null;
  const draft = active?.items.find((i) => i.kind === 'draft' && i.messageId);
  const sent = active?.items.filter((i) => i.kind === 'sent' && i.messageId).at(-1);
  const msgPatch = async (id: string, body: Record<string, unknown>, ok: string) => {
    const r = await apiSend(`/api/messages/${id}`, 'PATCH', body);
    if (r.error) return err(t, r.error);
    toast(ok);
    threads.reload();
  };
  const folders = [
    ['all', t('work.inbox.fAll')],
    ['to_send', t('crm.msgStatus.to_send')],
    ['sent_manually', t('crm.msgStatus.sent_manually')],
    ['replied', t('crm.msgStatus.replied')],
  ] as const;
  return (
    <div className="grid min-h-[560px] overflow-hidden rounded-lg border border-line bg-surface lg:grid-cols-[180px_320px_minmax(0,1fr)]">
      <nav
        aria-label={t('work.inbox.folders')}
        className={cn(
          'border-line p-2 max-lg:flex max-lg:gap-1 max-lg:overflow-x-auto max-lg:border-b lg:border-r',
          mobileOpen && 'max-lg:hidden',
        )}
      >
        {folders.map(([k, label]) => (
          <button
            key={k}
            type="button"
            aria-pressed={folder === k}
            onClick={() => setFolder(k)}
            className="flex h-8 w-full shrink-0 items-center gap-2 rounded-sm px-2 text-left text-label-14 text-ink-2 hover:bg-hover aria-pressed:bg-sunken aria-pressed:text-ink max-lg:h-10 max-lg:w-auto"
          >
            <span className="whitespace-nowrap">{label}</span>
          </button>
        ))}
      </nav>
      {threads.loading || threads.error ? (
        <div className="lg:col-span-2">
          <Loading error={threads.error} reload={threads.reload} />
        </div>
      ) : list.length === 0 ? (
        <div className="lg:col-span-2">
          <EmptyState art="inbox" title={t('crm.empty.inbox')}>
            {t('crm.empty.inboxBody')}
          </EmptyState>
        </div>
      ) : (
        <>
          <ul
            className={cn(
              'divide-y divide-line border-line lg:border-r',
              mobileOpen && 'max-lg:hidden',
            )}
          >
            {list.map((th) => {
              const Icon = chIcon[th.channel] ?? Mail;
              return (
                <li key={th.prospectId}>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveId(th.prospectId);
                      setMobileOpen(true);
                    }}
                    aria-current={active?.prospectId === th.prospectId ? 'true' : undefined}
                    className="grid w-full gap-0.5 px-4 py-3 text-left hover:bg-canvas aria-[current=true]:bg-accent-soft aria-[current=true]:shadow-[inset_2px_0_0_var(--accent)]"
                  >
                    <span className="flex items-center gap-2">
                      {th.awaitingAction ? (
                        <i className="size-1.5 rounded-full bg-accent" aria-hidden />
                      ) : null}
                      <b className="truncate text-label-14 font-semibold">{th.prospectName}</b>
                      <span className="ml-auto flex items-center gap-1.5 text-label-12 font-normal text-ink-3">
                        <Icon className="size-3.5" strokeWidth={1.75} aria-hidden />
                        {dt(fmt.tag, th.lastAt)}
                      </span>
                    </span>
                    {th.subject ? (
                      <span className="truncate text-label-13 font-normal">{th.subject}</span>
                    ) : null}
                    <span className="line-clamp-2 text-label-12 font-normal text-ink-3">
                      {th.preview}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <section
            aria-label={active?.prospectName ?? t('work.inbox.select')}
            className={cn('flex min-w-0 flex-col', !mobileOpen && 'max-lg:hidden')}
          >
            {active ? (
              <>
                <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
                  <Button
                    size="icon"
                    variant="ghost"
                    className="lg:hidden"
                    aria-label={t('work.inbox.back')}
                    onClick={() => setMobileOpen(false)}
                  >
                    <ArrowLeft aria-hidden strokeWidth={1.75} />
                  </Button>
                  <button
                    type="button"
                    onClick={() => setPanel(active.prospectId)}
                    className="min-w-0 flex-1 truncate text-left text-label-14 font-semibold hover:underline"
                  >
                    {active.prospectName}
                  </button>
                  {active.countryCode ? <CountryCode code={active.countryCode} /> : null}
                </header>
                <ol className="grid flex-1 content-start gap-3 overflow-y-auto px-4 py-4">
                  {active.items
                    .filter((i) => i.kind !== 'draft')
                    .map((m, i) => (
                      <li
                        key={i}
                        className={cn(
                          'max-w-[78%] rounded-md px-3 py-2.5 text-copy-14',
                          m.from === 'me'
                            ? 'justify-self-end bg-ink text-surface'
                            : 'border border-line bg-surface',
                        )}
                      >
                        <p
                          className={cn(
                            'mb-1 text-label-12',
                            m.from === 'me' ? 'text-surface/70' : 'text-ink-3',
                          )}
                        >
                          {m.from === 'me' ? t('work.inbox.me') : active.prospectName},{' '}
                          {dt(fmt.tag, m.at)}
                        </p>
                        <p className="whitespace-pre-line">{m.body}</p>
                      </li>
                    ))}
                </ol>
                {can('message:write') && draft?.messageId ? (
                  <div className="grid gap-2 border-t border-line bg-canvas p-3">
                    <p className="text-label-12 text-ink-3">{t('work.inbox.draft')}</p>
                    {draft.subject ? (
                      <p className="text-label-14 font-semibold">{draft.subject}</p>
                    ) : null}
                    <p className="whitespace-pre-line rounded-md border border-line bg-surface px-3 py-2 text-copy-14">
                      {draft.body}
                    </p>
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        onClick={async () => {
                          await navigator.clipboard.writeText(
                            `${draft.subject ?? ''}\n\n${draft.body}`.trim(),
                          );
                          void msgPatch(
                            draft.messageId!,
                            { status: 'copied' },
                            t('app.prospect.messageCopied'),
                          );
                        }}
                      >
                        <Copy aria-hidden strokeWidth={1.75} />
                        {t('crm.copyAndMark')}
                      </Button>
                      <Button
                        variant="primary"
                        onClick={() =>
                          void msgPatch(
                            draft.messageId!,
                            { status: 'sent_manually' },
                            t('crm.msgStatus.sent_manually'),
                          )
                        }
                      >
                        <Send aria-hidden strokeWidth={1.75} />
                        {t('crm.markSent')}
                      </Button>
                    </div>
                  </div>
                ) : can('message:write') && sent?.messageId && sent.status !== 'replied' ? (
                  <form
                    className="grid gap-2 border-t border-line bg-canvas p-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void msgPatch(
                        sent.messageId!,
                        { status: 'replied', replyText: reply },
                        t('crm.msgStatus.replied'),
                      );
                      setReply('');
                    }}
                  >
                    <Label htmlFor="ib-reply">{t('crm.replyText')}</Label>
                    <Textarea
                      id="ib-reply"
                      rows={3}
                      value={reply}
                      onChange={(e) => setReply(e.target.value)}
                      required
                    />
                    <Button type="submit" className="justify-self-end">
                      {t('crm.logReply')}
                    </Button>
                  </form>
                ) : null}
              </>
            ) : null}
          </section>
        </>
      )}
      <ProspectPanel id={panel} onClose={() => setPanel(null)} onChanged={threads.reload} />
    </div>
  );
}

/* ---------------- Tâches et agenda ---------------- */
interface AgendaItem {
  id: string;
  title: string;
  kind: string;
  start: string;
  end: string;
  who: string | null;
  prospectId: string | null;
  prospectName: string | null;
  done: boolean;
}
const typeIcon: Record<string, typeof Mail> = {
  email: Mail,
  call: Phone,
  whatsapp: MessageCircle,
  meeting: CalendarClock,
};
function monday(d = new Date()) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}
export function TasksView() {
  const t = useT();
  const fmt = useFormat();
  const { can } = usePerm();
  const tasks = useApi<{ items: ApiTask[] }>('/api/tasks?status=open&limit=200');
  const week = React.useMemo(() => monday(), []);
  const weekEnd = new Date(week.getTime() + 7 * 864e5);
  const agenda = useApi<{ items: AgendaItem[] }>(
    `/api/agenda?from=${week.toISOString()}&to=${weekEnd.toISOString()}`,
  );
  const [create, setCreate] = React.useState(false);
  const [kind, setKind] = React.useState('follow_up');
  const items = tasks.data?.items ?? [];
  const today = new Date();
  today.setHours(23, 59, 59, 999);
  const tomorrow = new Date(today.getTime() + 864e5);
  const group = (x: ApiTask) =>
    x.overdue
      ? 'overdue'
      : !x.dueAt
        ? 'later'
        : new Date(x.dueAt) <= today
          ? 'today'
          : new Date(x.dueAt) <= tomorrow
            ? 'tomorrow'
            : 'later';
  const days = Array.from({ length: 5 }, (_, i) => new Date(week.getTime() + i * 864e5));
  const hours = Array.from({ length: 10 }, (_, i) => 8 + i);
  return (
    <Tabs defaultValue="list" className="grid min-w-0 gap-4 [&>*]:min-w-0">
      <div className="flex flex-wrap items-center gap-3">
        <TabsList className="border-0">
          <TabsTrigger value="list">{t('app.common.list')}</TabsTrigger>
          <TabsTrigger value="agenda">{t('app.common.calendar')}</TabsTrigger>
        </TabsList>
        <span className="flex-1" />
        {can('task:write') ? (
          <Button variant="primary" onClick={() => setCreate(true)}>
            <Plus aria-hidden strokeWidth={1.75} />
            {t('work.tasks.newTask')}
          </Button>
        ) : null}
      </div>
      <TabsContent value="list" className="grid gap-4">
        {tasks.loading || tasks.error ? (
          <Loading error={tasks.error} reload={tasks.reload} />
        ) : items.length === 0 ? (
          <Panel>
            <EmptyState art="calendar" title={t('crm.empty.tasks')}>
              {t('crm.empty.tasksBody')}
            </EmptyState>
          </Panel>
        ) : (
          (['overdue', 'today', 'tomorrow', 'later'] as const).map((g) => {
            const list = items.filter((x) => group(x) === g);
            if (!list.length) return null;
            return (
              <section key={g} aria-labelledby={`g-${g}`}>
                <h2
                  id={`g-${g}`}
                  className={cn(
                    'mb-2 flex items-center gap-2 text-label-13',
                    g === 'overdue' ? 'text-bad' : 'text-ink-3',
                  )}
                >
                  {t(`work.tasks.groups.${g}`)}
                  <span className="tnum">{list.length}</span>
                </h2>
                <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
                  {list.map((task) => {
                    const Icon = typeIcon[task.kind] ?? CalendarClock;
                    return (
                      <li
                        key={task.id}
                        className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5 sm:grid-cols-[auto_minmax(0,1fr)_200px_140px_100px]"
                      >
                        <Checkbox
                          disabled={!can('task:write')}
                          aria-label={`${t('work.tasks.done')} : ${task.title}`}
                          onCheckedChange={async (v) => {
                            if (v !== true) return;
                            const r = await apiSend(`/api/tasks/${task.id}`, 'PATCH', {
                              status: 'done',
                            });
                            if (r.error) return err(t, r.error);
                            toast(t('home.taskDone'));
                            tasks.reload();
                          }}
                        />
                        <span className="flex min-w-0 items-center gap-2">
                          <Icon
                            className="size-4 shrink-0 text-ink-3"
                            strokeWidth={1.75}
                            aria-hidden
                          />
                          <span className="truncate text-label-14">{task.title}</span>
                          {task.source !== 'manual' ? (
                            <Badge tone="outline">{task.source}</Badge>
                          ) : null}
                        </span>
                        <span className="truncate text-label-13 font-normal text-ink-2 max-sm:hidden">
                          {task.prospectName ?? '—'}
                        </span>
                        <span className="truncate text-label-13 font-normal text-ink-2 max-sm:hidden">
                          {task.assigneeName ?? '—'}
                        </span>
                        <time
                          className={cn(
                            'text-right text-label-13 tnum',
                            task.overdue ? 'text-bad' : 'text-ink-3',
                          )}
                        >
                          {task.dueAt
                            ? new Date(task.dueAt).toLocaleString(fmt.tag, {
                                day: 'numeric',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : '—'}
                        </time>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })
        )}
      </TabsContent>
      <TabsContent value="agenda">
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <p className="border-b border-line px-4 py-2.5 text-label-14 font-semibold">
            {t('crm.week', {
              date: week.toLocaleDateString(fmt.tag, { day: 'numeric', month: 'long' }),
            })}
          </p>
          {agenda.data && agenda.data.items.length === 0 ? (
            <p className="px-4 py-3 text-copy-14 text-ink-3">{t('crm.empty.agenda')}</p>
          ) : null}
          <div className="grid min-w-[720px] grid-cols-[56px_repeat(5,minmax(0,1fr))]">
            <div />
            {days.map((d) => (
              <div
                key={d.toISOString()}
                className="border-b border-l border-line px-2 py-2 text-label-13"
              >
                {d.toLocaleDateString(fmt.tag, { weekday: 'short', day: 'numeric' })}
              </div>
            ))}
            <div className="relative col-span-6 grid grid-cols-[56px_repeat(5,minmax(0,1fr))]">
              <div>
                {hours.map((h) => (
                  <div
                    key={h}
                    className="h-12 border-b border-line pr-2 pt-1 text-right text-label-12 font-normal text-ink-3 tnum"
                  >{`${h}:00`}</div>
                ))}
              </div>
              {days.map((d, di) => (
                <div key={di} className="relative border-l border-line">
                  {hours.map((h) => (
                    <div key={h} className="h-12 border-b border-line" />
                  ))}
                  {(agenda.data?.items ?? [])
                    .filter((e) => new Date(e.start).toDateString() === d.toDateString())
                    .map((e) => {
                      const s = new Date(e.start);
                      const en = new Date(e.end);
                      const top = Math.max(0, (s.getHours() + s.getMinutes() / 60 - 8) * 48);
                      const h = Math.max(20, ((en.getTime() - s.getTime()) / 3.6e6) * 48 - 4);
                      return (
                        <div
                          key={e.id}
                          className={cn(
                            'absolute inset-x-1 overflow-hidden rounded-sm border-l-2 border-accent bg-accent-soft px-1.5 py-1 text-label-12',
                            e.done && 'opacity-50',
                          )}
                          style={{ top: `${top + 2}px`, height: `${h}px` }}
                        >
                          <p className="truncate font-semibold">{e.title}</p>
                          <p className="truncate font-normal text-ink-2">
                            {e.prospectName ?? e.who ?? ''}
                          </p>
                        </div>
                      );
                    })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </TabsContent>
      <Dialog open={create} onOpenChange={setCreate}>
        <DialogContent closeLabel={t('app.common.close')}>
          <DialogHeader>
            <DialogTitle>{t('work.tasks.newTask')}</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const due = String(f.get('due') || '');
              const r = await apiSend('/api/tasks', 'POST', {
                title: String(f.get('title')),
                kind,
                ...(due ? { dueAt: new Date(due).toISOString() } : {}),
              });
              if (r.error) return err(t, r.error);
              setCreate(false);
              toast(t('work.tasks.created'));
              tasks.reload();
              agenda.reload();
            }}
          >
            <Field id="tt" label={t('work.tasks.taskTitle')}>
              <Input name="title" required maxLength={200} />
            </Field>
            <div className="grid gap-1.5">
              <Label htmlFor="tk">{t('crm.stepKind')}</Label>
              <Select value={kind} onValueChange={setKind}>
                <SelectTrigger id="tk">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(
                    [
                      'call',
                      'email',
                      'whatsapp',
                      'meeting',
                      'follow_up',
                      'linkedin_manual',
                      'other',
                    ] as const
                  ).map((k) => (
                    <SelectItem key={k} value={k}>
                      {t(`crm.taskKinds.${k}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Field id="td" label={t('work.tasks.taskDue')}>
              <Input name="due" type="datetime-local" />
            </Field>
            <DialogFooter>
              <Button variant="ghost" type="button" onClick={() => setCreate(false)}>
                {t('app.common.cancel')}
              </Button>
              <Button variant="primary" type="submit">
                {t('app.common.create')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Tabs>
  );
}

/* ---------------- Séquences ---------------- */
type StepDraft = { day: number; channel: string; kind: 'task' | 'draft'; title: string };
const seqIcon: Record<string, typeof Mail> = { email: Mail, phone: Phone, whatsapp: MessageCircle };
export function SequencesView() {
  const t = useT();
  const fmt = useFormat();
  const { can } = usePerm();
  const seqs = useSequences();
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [create, setCreate] = React.useState(false);
  const [steps, setSteps] = React.useState<StepDraft[]>([
    { day: 0, channel: 'email', kind: 'draft', title: '' },
  ]);
  const list = seqs.data?.items ?? [];
  const seq = list.find((s) => s.id === activeId) ?? list[0] ?? null;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-label-13 font-normal text-ink-2">{t('work.sequences.noAuto')}</p>
        <span className="flex-1" />
        {can('sequence:manage') ? (
          <Button variant="primary" onClick={() => setCreate(true)}>
            <Plus aria-hidden strokeWidth={1.75} />
            {t('crm.newSequence')}
          </Button>
        ) : null}
      </div>
      {seqs.loading || seqs.error ? (
        <Loading error={seqs.error} reload={seqs.reload} />
      ) : !seq ? (
        <Panel>
          <EmptyState art="flow" title={t('crm.empty.sequences')}>
            {t('crm.empty.sequencesBody')}
          </EmptyState>
        </Panel>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
          <ul className="grid content-start divide-y divide-line self-start overflow-hidden rounded-lg border border-line bg-surface">
            {list.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => setActiveId(s.id)}
                  aria-current={s.id === seq.id ? 'true' : undefined}
                  className="grid w-full gap-1 px-4 py-3 text-left hover:bg-canvas aria-[current=true]:bg-accent-soft aria-[current=true]:shadow-[inset_2px_0_0_var(--accent)]"
                >
                  <span className="text-label-14 font-semibold">{s.name}</span>
                  <span className="flex gap-3 text-label-12 font-normal text-ink-3 tnum">
                    <span>{t('work.sequences.enrolled', { n: s.enrolled })}</span>
                    <span>{t('work.sequences.reply', { pct: fmt.pct(s.replyRate) })}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <section
            aria-labelledby="h-seq"
            className="overflow-hidden rounded-lg border border-line bg-surface"
          >
            <header className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-4">
              <h2 id="h-seq" className="t-heading-20">
                {seq.name}
              </h2>
              <span className="text-label-13 font-normal text-ink-3 tnum">
                {t('work.sequences.enrolled', { n: seq.enrolled })},{' '}
                {t('work.sequences.active', { n: seq.active })}
              </span>
              <Badge className="ml-auto">{seq.status}</Badge>
            </header>
            <ol className="px-5 py-4">
              {seq.steps.map((s, i) => {
                const Icon = seqIcon[s.channel] ?? CalendarClock;
                return (
                  <li
                    key={i}
                    className="grid grid-cols-[56px_32px_minmax(0,1fr)] items-start gap-3 pb-4 last:pb-0"
                  >
                    <span className="pt-1.5 text-label-13 text-ink-3 tnum">
                      {t('work.sequences.step', { n: s.day })}
                    </span>
                    <span className="grid size-8 place-items-center rounded-full border border-line">
                      <Icon className="size-4 text-ink-2" strokeWidth={1.75} aria-hidden />
                    </span>
                    <div className="rounded-md border border-line px-3 py-2.5">
                      <p className="flex flex-wrap items-baseline gap-2 text-label-14 font-semibold">
                        {s.title}
                        <span className="text-label-12 font-normal text-ink-3">
                          {t(`crm.stepKinds.${s.kind}`)},{' '}
                          {t(`app.channels.${s.channel}` as MessageKey)}
                        </span>
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
            <p className="border-t border-line px-5 py-3 text-label-12 font-normal text-ink-3">
              {t('crm.enroll')} :{' '}
              <Link href="/prospects" className="text-accent-text hover:underline">
                {t('app.nav.prospects')}
              </Link>
            </p>
          </section>
        </div>
      )}
      <Dialog open={create} onOpenChange={setCreate}>
        <DialogContent closeLabel={t('app.common.close')} className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('crm.newSequence')}</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const name = String(new FormData(e.currentTarget).get('name'));
              const r = await apiSend('/api/sequences', 'POST', {
                name,
                status: 'active',
                steps: [...steps].sort((a, b) => a.day - b.day),
              });
              if (r.error) return err(t, r.error);
              setCreate(false);
              setSteps([{ day: 0, channel: 'email', kind: 'draft', title: '' }]);
              toast(t('crm.seqCreated'));
              seqs.reload();
            }}
          >
            <Field id="sq-name" label={t('crm.seqName')}>
              <Input name="name" required maxLength={80} />
            </Field>
            <ol className="grid gap-2">
              {steps.map((s, i) => (
                <li
                  key={i}
                  className="grid grid-cols-[64px_minmax(0,1fr)] gap-2 sm:grid-cols-[64px_120px_100px_minmax(0,1fr)]"
                >
                  <Input
                    type="number"
                    min={0}
                    max={365}
                    value={s.day}
                    aria-label={t('crm.stepDay')}
                    onChange={(e) =>
                      setSteps((x) =>
                        x.map((y, j) => (j === i ? { ...y, day: Number(e.target.value) } : y)),
                      )
                    }
                  />
                  <select
                    aria-label={t('crm.stepChannel')}
                    value={s.channel}
                    onChange={(e) =>
                      setSteps((x) =>
                        x.map((y, j) => (j === i ? { ...y, channel: e.target.value } : y)),
                      )
                    }
                    className="h-9 rounded-sm border border-line-strong bg-surface px-2 text-copy-14"
                  >
                    {['email', 'phone', 'whatsapp', 'linkedin_manual', 'other'].map((c) => (
                      <option key={c} value={c}>
                        {c === 'other'
                          ? t('crm.taskKinds.other')
                          : t(`app.channels.${c}` as MessageKey)}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={t('crm.stepKind')}
                    value={s.kind}
                    onChange={(e) =>
                      setSteps((x) =>
                        x.map((y, j) => (j === i ? { ...y, kind: e.target.value as 'task' } : y)),
                      )
                    }
                    className="h-9 rounded-sm border border-line-strong bg-surface px-2 text-copy-14"
                  >
                    <option value="task">{t('crm.stepKinds.task')}</option>
                    <option value="draft">{t('crm.stepKinds.draft')}</option>
                  </select>
                  <Input
                    required
                    aria-label={t('crm.stepTitle')}
                    placeholder={t('crm.stepTitle')}
                    value={s.title}
                    onChange={(e) =>
                      setSteps((x) =>
                        x.map((y, j) => (j === i ? { ...y, title: e.target.value } : y)),
                      )
                    }
                  />
                </li>
              ))}
            </ol>
            <Button
              type="button"
              variant="ghost"
              className="justify-self-start"
              onClick={() =>
                setSteps((x) => [
                  ...x,
                  { day: (x.at(-1)?.day ?? 0) + 3, channel: 'email', kind: 'task', title: '' },
                ])
              }
            >
              <Plus aria-hidden strokeWidth={1.75} />
              {t('crm.addStep')}
            </Button>
            <DialogFooter>
              <Button type="submit" variant="primary">
                {t('app.common.create')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
