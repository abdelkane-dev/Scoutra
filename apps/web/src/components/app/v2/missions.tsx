'use client';
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Lock, Pause, Play, Plus, Square, ThumbsDown, ThumbsUp } from 'lucide-react';
import {
  Badge,
  Button,
  Checkbox,
  CountryCode,
  EmptyState,
  Field,
  Input,
  Panel,
  PanelHeader,
  PanelTitle,
  Segmented,
  Status,
  Textarea,
  buttonVariants,
  cn,
  toast,
} from '@scoutra/ui';
import type { MessageKey } from '@scoutra/i18n';
import { apiSend } from '@/lib/api';
import { useFormat, useT } from '@/lib/i18n/client';
import { useLevel } from '@/lib/level';
import {
  V2,
  useV2,
  type Cadence,
  type Mission,
  type MissionRun,
  type MissionStatus,
  type ReviewItem,
} from '@/lib/v2-api';
import { CountryPicker } from '../country-picker';
import { usePerm } from '../app-provider';
import { Confirm, Gate, useRelative } from './shared';

const CADENCES: Cadence[] = ['daily', 'weekdays', 'weekly', 'manual'];

export function MissionStatusBadge({ status }: { status: MissionStatus }) {
  const t = useT();
  const tone =
    status === 'active'
      ? 'ok'
      : status === 'paused' || status === 'budget_reached'
        ? 'warn'
        : 'none';
  return (
    <Status tone={tone} soft>
      {t(`v2.missions.status.${status}`)}
    </Status>
  );
}

function CreditMeter({ used, cap }: { used: number; cap: number }) {
  const pct = Math.min(100, (used / Math.max(1, cap)) * 100);
  return (
    <span className="block h-1.5 w-full overflow-hidden rounded-full bg-sunken" aria-hidden>
      <span
        className={cn('block h-full rounded-full', pct >= 100 ? 'bg-warn' : 'bg-ink')}
        style={{ width: `${pct}%` }}
      />
    </span>
  );
}

/* ----------------------------------- Liste ----------------------------------- */
export function MissionsList() {
  const t = useT();
  const fmt = useFormat();
  const rel = useRelative();
  const m = useV2<{ items: Mission[] }>(V2.missions);
  return (
    <Gate
      loading={m.loading}
      error={m.error}
      unavailable={m.unavailable}
      reload={m.reload}
      art="flow"
    >
      {(m.data?.items ?? []).length === 0 ? (
        <Panel>
          <EmptyState
            art="flow"
            title={t('v2.missions.empty')}
            action={
              <>
                <Link href="/missions/new" className={buttonVariants({ variant: 'primary' })}>
                  {t('v2.missions.new')}
                </Link>
                <Link href="/start" className={buttonVariants({ variant: 'secondary' })}>
                  {t('v2.today.start')}
                </Link>
              </>
            }
          >
            {t('v2.missions.emptyBody')}
          </EmptyState>
        </Panel>
      ) : (
        <ul className="grid gap-px overflow-hidden rounded-lg border border-line bg-line md:grid-cols-2">
          {m.data!.items.map((x) => (
            <li key={x.id} className="bg-surface">
              <Link
                href={`/missions/${encodeURIComponent(x.id)}`}
                className="grid h-full gap-3 p-4 hover:bg-hover sm:p-5"
              >
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block truncate t-heading-16">{x.name}</span>
                    <span className="line-clamp-2 text-copy-14 text-ink-2">{x.objective}</span>
                  </span>
                  <MissionStatusBadge status={x.status} />
                </span>
                <span className="flex flex-wrap gap-1">
                  {x.countries.slice(0, 8).map((c) => (
                    <CountryCode key={c} code={c} />
                  ))}
                </span>
                <span className="grid gap-1.5">
                  <CreditMeter used={x.creditsUsed} cap={x.creditCap} />
                  <span className="flex flex-wrap justify-between gap-2 text-label-12 font-normal text-ink-3 tnum">
                    <span>
                      {t('v2.missions.detail.used', {
                        used: fmt.n(x.creditsUsed),
                        cap: fmt.n(x.creditCap),
                      })}
                    </span>
                    <span>
                      {t(`v2.missions.cadence.${x.cadence}`)}
                      {x.status === 'active' && x.nextRunAt
                        ? ` · ${rel(x.nextRunAt, fmt.tag)}`
                        : ''}
                    </span>
                  </span>
                </span>
                {typeof x.delivered === 'number' ? (
                  <span className="text-label-13 text-ink-2 tnum">
                    {t('v2.missions.cols.delivered')} :{' '}
                    <b className="font-semibold text-ink">{fmt.n(x.delivered)}</b>
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Gate>
  );
}

/* ---------------------------------- Formulaire ---------------------------------- */
export interface MissionDraft {
  name: string;
  objective: string;
  countries: string[];
  cadence: Cadence;
  creditCap: number;
  perRun: number;
  validateProspects: boolean;
  pauseWhenIdle: boolean;
  alertEmail: boolean;
}

export function MissionForm({
  initial,
  missionId,
}: {
  initial?: Partial<MissionDraft>;
  missionId?: string;
}) {
  const t = useT();
  const router = useRouter();
  const { level } = useLevel();
  const [d, setD] = React.useState<MissionDraft>({
    name: '',
    objective: '',
    countries: [],
    cadence: 'daily',
    creditCap: 200,
    perRun: 20,
    validateProspects: false,
    pauseWhenIdle: true,
    alertEmail: false,
    ...initial,
  });
  const [busy, setBusy] = React.useState(false);
  const [tried, setTried] = React.useState(false);
  const set = <K extends keyof MissionDraft>(k: K, v: MissionDraft[K]) =>
    setD((x) => ({ ...x, [k]: v }));
  const valid = d.objective.trim().length >= 6 && d.countries.length > 0 && d.creditCap > 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!valid) return;
    setBusy(true);
    const body = { ...d, name: d.name.trim() || d.objective.trim().slice(0, 60) };
    const r = missionId
      ? await apiSend<Mission>(V2.mission(missionId), 'PATCH', body)
      : await apiSend<Mission>(V2.missions, 'POST', body);
    setBusy(false);
    if (r.error) {
      toast(
        r.error.status === 404
          ? t('v2.na.title')
          : r.error.message || t('v2.na.error', { code: r.error.code }),
      );
      return;
    }
    toast(t(missionId ? 'v2.missions.form.saved' : 'v2.missions.form.created'));
    router.push(`/missions/${encodeURIComponent(r.data.id ?? missionId ?? '')}`);
  };

  return (
    <form
      onSubmit={(e) => void submit(e)}
      className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start"
    >
      <Panel className="grid gap-5 p-4 sm:p-6">
        <Field
          id="m-objective"
          label={t('v2.missions.form.objective')}
          hint={t('v2.missions.form.objectiveHint')}
          error={tried && d.objective.trim().length < 6 ? t('v2.start.required') : undefined}
        >
          <Textarea
            rows={3}
            maxLength={600}
            placeholder={t('v2.missions.form.objectivePlaceholder')}
            value={d.objective}
            onChange={(e) => set('objective', e.target.value)}
          />
        </Field>
        <Field id="m-name" label={t('v2.missions.form.name')}>
          <Input maxLength={80} value={d.name} onChange={(e) => set('name', e.target.value)} />
        </Field>
        <div className="grid gap-1.5">
          <p className="text-label-13">{t('v2.missions.form.countries')}</p>
          <CountryPicker multiple value={d.countries} onChange={(v) => set('countries', v)} />
          {tried && d.countries.length === 0 ? (
            <p className="text-label-12 text-bad">{t('v2.start.required')}</p>
          ) : null}
        </div>
        <div className="grid gap-1.5">
          <p className="text-label-13">{t('v2.missions.form.cadence')}</p>
          <Segmented
            label={t('v2.missions.form.cadence')}
            value={d.cadence}
            onChange={(v) => set('cadence', v)}
            options={CADENCES.map((c) => ({ value: c, label: t(`v2.missions.cadence.${c}`) }))}
            className="flex-wrap"
          />
        </div>
      </Panel>
      <div className="grid gap-4">
        <Panel className="grid gap-4 p-4 sm:p-5">
          <Field id="m-cap" label={t('v2.missions.form.cap')} hint={t('v2.missions.form.capHint')}>
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={100000}
              value={d.creditCap}
              onChange={(e) => set('creditCap', Math.max(0, Number(e.target.value) || 0))}
            />
          </Field>
          {level !== 'guided' ? (
            <Field id="m-perrun" label={t('v2.missions.form.perRun')}>
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={500}
                value={d.perRun}
                onChange={(e) => set('perRun', Math.max(1, Number(e.target.value) || 1))}
              />
            </Field>
          ) : null}
        </Panel>
        <Panel className="grid gap-3 p-4 sm:p-5">
          <p className="text-label-14 font-semibold">{t('v2.missions.form.validation')}</p>
          <label className="flex items-start gap-2.5 text-copy-14">
            <Checkbox
              checked={d.validateProspects}
              onCheckedChange={(v) => set('validateProspects', v === true)}
              className="mt-0.5"
            />
            {t('v2.missions.form.validateProspects')}
          </label>
          <p className="flex items-start gap-2.5 text-copy-14 text-ink-2">
            <Lock className="mt-0.5 size-4 shrink-0 text-ink-3" strokeWidth={1.75} aria-hidden />
            <span>
              {t('v2.missions.form.validateMessages')}.{' '}
              <span className="text-ink-3">{t('v2.missions.form.validationLocked')}</span>
            </span>
          </p>
          <label className="flex items-start gap-2.5 text-copy-14">
            <Checkbox
              checked={d.pauseWhenIdle}
              onCheckedChange={(v) => set('pauseWhenIdle', v === true)}
              className="mt-0.5"
            />
            {t('v2.missions.form.pauseIdle')}
          </label>
          <label className="flex items-start gap-2.5 text-copy-14">
            <Checkbox
              checked={d.alertEmail}
              onCheckedChange={(v) => set('alertEmail', v === true)}
              className="mt-0.5"
            />
            {t('v2.missions.form.alertEmail')}
          </label>
        </Panel>
        <Button type="submit" variant="primary" size="lg" disabled={busy}>
          {t(missionId ? 'v2.missions.form.save' : 'v2.missions.form.create')}
        </Button>
      </div>
    </form>
  );
}

/* ----------------------------------- Détail ----------------------------------- */
export function MissionDetail({ id }: { id: string }) {
  const t = useT();
  const fmt = useFormat();
  const rel = useRelative();
  const { can } = usePerm();
  const m = useV2<Mission>(V2.mission(id));
  const runs = useV2<{ items: MissionRun[] }>(V2.missionRuns(id));
  const review = useV2<{ items: ReviewItem[] }>(
    m.data?.validateProspects ? V2.missionReview(id) : null,
  );
  const [confirmStop, setConfirmStop] = React.useState(false);
  // Suivi d'un passage en cours : relecture toutes les 4 s jusqu'à la fin.
  const running = (runs.data?.items ?? []).some(
    (r) => r.status === 'running' || r.status === 'queued',
  );
  React.useEffect(() => {
    if (!running) return;
    const h = window.setInterval(() => {
      runs.reload();
      m.reload();
    }, 4000);
    return () => window.clearInterval(h);
  }, [running, runs.reload, m.reload]);
  const [openRun, setOpenRun] = React.useState<string | null>(null);
  const canWrite = can('campaign:write');
  // Codes du journal (docs/api.md, lot 3) traduits ; un code inconnu reste affiché tel quel.
  const logLabel = (l: string) => {
    const [code, arg = ''] = l.split(':');
    const known = [
      'queue_not_processed',
      'budget_reached',
      'insufficient_credits',
      'quota_exceeded',
      'delivered',
      'sources',
    ];
    if (!code || !known.includes(code)) return l;
    if (code === 'sources')
      return t(
        arg === 'free'
          ? 'v2.missions.detail.logCodes.sourcesFree'
          : 'v2.missions.detail.logCodes.sourcesAll',
      );
    return t(`v2.missions.detail.logCodes.${code}` as MessageKey, { n: arg });
  };

  const action = async (a: 'run' | 'pause' | 'resume' | 'stop') => {
    const r = await apiSend<Mission>(V2.missionAction(id, a), 'POST', {});
    if (r.error) {
      toast(r.error.message || t('v2.na.error', { code: r.error.code }));
      return;
    }
    toast(
      t(
        a === 'run'
          ? 'v2.missions.detail.runStarted'
          : a === 'pause'
            ? 'v2.missions.detail.paused'
            : a === 'resume'
              ? 'v2.missions.detail.resumed'
              : 'v2.missions.detail.stopped',
      ),
    );
    m.reload();
    runs.reload();
  };
  const decide = async (itemId: string, decision: 'approve' | 'reject') => {
    const r = await apiSend(V2.missionReview(id), 'POST', { id: itemId, decision });
    if (r.error) return toast(r.error.message || t('v2.na.error', { code: r.error.code }));
    toast(
      t(decision === 'approve' ? 'v2.missions.detail.approved' : 'v2.missions.detail.rejected'),
    );
    review.setData((d) => (d ? { items: d.items.filter((i) => i.id !== itemId) } : d));
  };

  return (
    <Gate
      loading={m.loading}
      error={m.error}
      unavailable={m.unavailable}
      reload={m.reload}
      art="flow"
    >
      {m.data ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start">
          <div className="grid min-w-0 gap-4">
            <Panel>
              <div className="grid gap-4 p-4 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="grid min-w-0 gap-2">
                    <h2 className="t-heading-20">{m.data.name}</h2>
                    <p className="text-label-12 text-ink-3">{t('v2.missions.detail.objective')}</p>
                    <p className="max-w-[68ch] text-copy-16 text-ink">{m.data.objective}</p>
                  </div>
                  <MissionStatusBadge status={m.data.status} />
                </div>
                <div className="flex flex-wrap gap-1">
                  {m.data.countries.map((c) => (
                    <CountryCode key={c} code={c} />
                  ))}
                </div>
                <div className="grid gap-1.5">
                  <CreditMeter used={m.data.creditsUsed} cap={m.data.creditCap} />
                  <p className="text-label-12 font-normal text-ink-3 tnum">
                    {t('v2.missions.detail.used', {
                      used: fmt.n(m.data.creditsUsed),
                      cap: fmt.n(m.data.creditCap),
                    })}
                  </p>
                </div>
                {canWrite ? (
                  <div className="flex flex-wrap gap-2">
                    {m.data.status !== 'stopped' ? (
                      <Button variant="ink" onClick={() => void action('run')}>
                        <Play className="size-4" strokeWidth={1.75} aria-hidden />
                        {t('v2.missions.detail.run')}
                      </Button>
                    ) : null}
                    {m.data.status === 'active' ? (
                      <Button variant="secondary" onClick={() => void action('pause')}>
                        <Pause className="size-4" strokeWidth={1.75} aria-hidden />
                        {t('v2.missions.detail.pause')}
                      </Button>
                    ) : m.data.status === 'paused' || m.data.status === 'draft' ? (
                      <Button variant="secondary" onClick={() => void action('resume')}>
                        <Play className="size-4" strokeWidth={1.75} aria-hidden />
                        {t('v2.missions.detail.resume')}
                      </Button>
                    ) : null}
                    {m.data.status !== 'stopped' ? (
                      <Button variant="ghost" onClick={() => setConfirmStop(true)}>
                        <Square className="size-4" strokeWidth={1.75} aria-hidden />
                        {t('v2.missions.detail.stop')}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </Panel>

            {m.data.validateProspects ? (
              <Panel aria-labelledby="h-review">
                <PanelHeader>
                  <PanelTitle id="h-review">{t('v2.missions.detail.review')}</PanelTitle>
                  {review.data ? (
                    <Badge className="ml-auto tnum">{fmt.n(review.data.items.length)}</Badge>
                  ) : null}
                </PanelHeader>
                <Gate
                  bare
                  loading={review.loading}
                  error={review.error}
                  unavailable={review.unavailable}
                  reload={review.reload}
                  rows={3}
                >
                  {(review.data?.items ?? []).length === 0 ? (
                    <p className="px-4 py-4 text-copy-14 text-ink-3">
                      {t('v2.missions.detail.reviewEmpty')}
                    </p>
                  ) : (
                    <ul className="divide-y divide-line">
                      {review.data!.items.map((r) => (
                        <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                          <div className="min-w-0 flex-1">
                            <p className="flex items-center gap-2 text-label-14 font-medium">
                              {r.name}
                              {r.countryCode ? <CountryCode code={r.countryCode} /> : null}
                            </p>
                            {r.reason ? (
                              <p className="text-copy-14 text-ink-2">{r.reason}</p>
                            ) : null}
                          </div>
                          {canWrite ? (
                            <span className="flex gap-1.5">
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => void decide(r.id, 'approve')}
                              >
                                <ThumbsUp className="size-3.5" strokeWidth={1.75} aria-hidden />
                                {t('v2.missions.detail.approve')}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => void decide(r.id, 'reject')}
                              >
                                <ThumbsDown className="size-3.5" strokeWidth={1.75} aria-hidden />
                                {t('v2.missions.detail.reject')}
                              </Button>
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </Gate>
              </Panel>
            ) : null}

            <Panel aria-labelledby="h-runs">
              <PanelHeader>
                <PanelTitle id="h-runs">{t('v2.missions.detail.history')}</PanelTitle>
              </PanelHeader>
              <Gate
                bare
                loading={runs.loading}
                error={runs.error}
                unavailable={runs.unavailable}
                reload={runs.reload}
                rows={4}
              >
                {(runs.data?.items ?? []).length === 0 ? (
                  <p className="px-4 py-4 text-copy-14 text-ink-3">
                    {m.data.cadence === 'manual' || !m.data.nextRunAt
                      ? t('v2.missions.detail.noRunsManual')
                      : t('v2.missions.detail.noRuns', { when: rel(m.data.nextRunAt, fmt.tag) })}
                  </p>
                ) : (
                  <ol className="relative grid">
                    <span
                      aria-hidden
                      className="absolute bottom-6 left-[27px] top-6 border-l border-dashed border-line-strong"
                    />
                    {runs.data!.items.map((r) => (
                      <li
                        key={r.id}
                        className="relative grid grid-cols-[56px_minmax(0,1fr)] border-b border-line last:border-0"
                      >
                        <span className="grid place-items-center py-3">
                          <span
                            className={cn(
                              'relative z-10 size-2.5 rounded-full ring-4 ring-surface',
                              r.status === 'done'
                                ? 'bg-ok'
                                : r.status === 'failed'
                                  ? 'bg-bad'
                                  : r.status === 'running'
                                    ? 'bg-accent'
                                    : 'bg-line-strong',
                            )}
                            aria-hidden
                          />
                        </span>
                        <div className="grid gap-1 py-3 pr-4">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                            <time className="text-label-14 font-medium">
                              {new Date(r.startedAt).toLocaleString(fmt.tag, {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })}
                            </time>
                            <Status
                              tone={
                                r.status === 'done' ? 'ok' : r.status === 'failed' ? 'bad' : 'none'
                              }
                            >
                              {t(`v2.missions.detail.runStatus.${r.status}`)}
                            </Status>
                          </div>
                          <p className="flex flex-wrap gap-x-4 text-label-13 font-normal text-ink-2 tnum">
                            <span>
                              {t('v2.missions.detail.runCols.found')} {fmt.n(r.found ?? 0)}
                            </span>
                            <span>
                              {t('v2.missions.detail.runCols.new')}{' '}
                              <b className="font-semibold text-ink">{fmt.n(r.fresh ?? 0)}</b>
                            </span>
                            <span>
                              {t('v2.missions.detail.runCols.credits')} {fmt.n(r.credits ?? 0)}
                            </span>
                          </p>
                          {r.log?.length ? (
                            <details
                              open={openRun === r.id}
                              onToggle={(e) =>
                                setOpenRun((e.target as HTMLDetailsElement).open ? r.id : null)
                              }
                            >
                              <summary className="cursor-pointer text-label-12 text-ink-3 hover:text-ink">
                                {t('v2.missions.detail.log')}
                              </summary>
                              <ol className="mt-2 grid gap-1 border-l-2 border-line pl-3 text-label-12 font-normal text-ink-2">
                                {r.log.map((l, i) => (
                                  <li key={i}>{logLabel(l)}</li>
                                ))}
                              </ol>
                            </details>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </Gate>
            </Panel>
          </div>
          <aside className="grid content-start gap-4">
            <Panel aria-labelledby="h-mset">
              <PanelHeader>
                <PanelTitle id="h-mset">{t('v2.missions.detail.settings')}</PanelTitle>
              </PanelHeader>
              <dl className="grid gap-3 p-4 text-copy-14">
                {(
                  [
                    [t('v2.missions.form.cadence'), t(`v2.missions.cadence.${m.data.cadence}`)],
                    [t('v2.missions.form.cap'), fmt.n(m.data.creditCap)],
                    [t('v2.missions.form.perRun'), m.data.perRun ? fmt.n(m.data.perRun) : '—'],
                    [
                      t('v2.missions.cols.next'),
                      m.data.status === 'active' ? rel(m.data.nextRunAt, fmt.tag) : '—',
                    ],
                    [t('v2.missions.cols.delivered'), fmt.n(m.data.delivered ?? 0)],
                  ] as const
                ).map(([k, v]) => (
                  <div
                    key={k}
                    className="flex justify-between gap-3 border-b border-line pb-2 last:border-0 last:pb-0"
                  >
                    <dt className="text-ink-3">{k}</dt>
                    <dd className="text-right font-medium tnum">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="flex gap-2 border-t border-line px-4 py-3 text-label-12 font-normal text-ink-3">
                <Lock className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
                {t('v2.missions.form.validationLocked')}
              </p>
            </Panel>
          </aside>
          <Confirm
            open={confirmStop}
            onOpenChange={setConfirmStop}
            title={t('v2.missions.detail.stop')}
            body={t('v2.missions.detail.stopConfirm')}
            confirm={t('v2.missions.detail.stop')}
            cancel={t('v2.today.cancel')}
            danger
            onConfirm={() => {
              setConfirmStop(false);
              void action('stop');
            }}
          />
        </div>
      ) : null}
    </Gate>
  );
}

export function NewMissionButton() {
  const t = useT();
  return (
    <Link href="/missions/new" className={buttonVariants({ variant: 'primary' })}>
      <Plus className="size-4" strokeWidth={1.75} aria-hidden />
      {t('v2.missions.new')}
    </Link>
  );
}
