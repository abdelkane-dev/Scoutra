'use client';
import * as React from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  BellRing,
  CalendarClock,
  Check,
  ChevronDown,
  Lightbulb,
  Mail,
  Phone,
  Radio,
  X,
} from 'lucide-react';
import {
  Badge,
  Button,
  CountryCode,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Panel,
  PanelHeader,
  PanelTitle,
  buttonVariants,
  cn,
  toast,
} from '@scoutra/ui';
import { apiSend } from '@/lib/api';
import { useFormat, useT } from '@/lib/i18n/client';
import { useLevel } from '@/lib/level';
import { V2, useV2, type Mission, type TodayItem, type TodayResult } from '@/lib/v2-api';
import { CopyButton, Gate, NotYet, useRelative } from './shared';
import { SendDialog } from './send-dialog';
import { MissionStatusBadge } from './missions';

const SKIP = ['not_fit', 'already_client', 'bad_data', 'no_need', 'other'] as const;
type Act = 'contacted' | 'snooze' | 'skip';

/** Canal affiché avec son icône : l'e-mail ouvre l'envoi validé, le reste reste manuel. */
const CHANNELS = ['email', 'phone', 'whatsapp', 'sms', 'linkedin', 'form', 'visit'] as const;
function ChannelTag({ channel }: { channel?: string | null }) {
  const t = useT();
  if (!channel) return null;
  const known = CHANNELS.find((c) => c === channel.toLowerCase());
  const email = /mail/i.test(channel);
  const Icon = email ? Mail : Phone;
  return (
    <span className="inline-flex h-6 items-center gap-1.5 rounded-xs border border-line px-1.5 text-label-12 text-ink-2">
      <Icon className="size-3.5" strokeWidth={1.75} aria-hidden />
      {known ? t(`v2.channels.${known}`) : channel}
    </span>
  );
}

/**
 * File « Aujourd'hui » : un seul moment fort sur l'accueil. Classement par priorité, raison
 * lisible en une phrase, et quatre gestes : envoyer/copier, contacté, reporter, écarter.
 */
export function TodayView() {
  const t = useT();
  const fmt = useFormat();
  const { level } = useLevel();
  const reduce = useReducedMotion();
  const q = useV2<TodayResult>(V2.today);
  const missions = useV2<{ items: Mission[] }>(V2.missions);
  const [open, setOpen] = React.useState<string | null>(null);
  const [skipFor, setSkipFor] = React.useState<TodayItem | null>(null);
  const [sendFor, setSendFor] = React.useState<TodayItem | null>(null);
  const [handled, setHandled] = React.useState(0);

  const items = React.useMemo(
    () => [...(q.data?.items ?? [])].sort((a, b) => b.priority - a.priority),
    [q.data],
  );
  React.useEffect(() => {
    if (items[0] && open === null) setOpen(items[0].id);
  }, [items, open]);

  const act = async (item: TodayItem, action: Act, reason?: string) => {
    const r = await apiSend(V2.todayAction(item.id), 'POST', { action, reason });
    if (r.error) {
      toast(r.error.message || t('v2.na.error', { code: r.error.code }));
      return;
    }
    toast(
      t(
        action === 'contacted'
          ? 'v2.today.toasts.contact'
          : action === 'snooze'
            ? 'v2.today.toasts.snooze'
            : 'v2.today.toasts.skip',
      ),
    );
    setHandled((n) => n + 1);
    q.setData((d) => (d ? { ...d, items: d.items.filter((i) => i.id !== item.id) } : d));
    const next = items.find((i) => i.id !== item.id);
    setOpen(next?.id ?? null);
  };

  const hasMissions = (missions.data?.items ?? []).some((m) => m.status === 'active');
  const doneToday = (q.data?.doneToday ?? 0) + handled;
  const visible = level === 'guided' ? items.slice(0, 5) : items;
  const aside = level !== 'guided' && !(q.unavailable && missions.unavailable);

  return (
    <div className={cn('grid gap-5', aside && 'xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start')}>
      <section aria-labelledby="h-today" className="grid min-w-0 gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="h-today" className="t-heading-20">
            {t('v2.today.title')}
          </h2>
          {q.data ? (
            <p className="flex gap-4 text-label-13 font-normal text-ink-2 tnum">
              <span>{t('v2.today.count', { n: fmt.n(items.length) })}</span>
              {doneToday ? (
                <span className="text-ok">{t('v2.today.done', { n: fmt.n(doneToday) })}</span>
              ) : null}
            </p>
          ) : null}
        </div>

        {q.unavailable ? (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border border-dashed border-line-strong bg-surface px-5 py-4">
            <div className="min-w-0 flex-1">
              <p className="text-label-14 font-semibold">{t('v2.na.title')}</p>
              <p className="max-w-[72ch] text-copy-14 text-ink-2">{t('v2.today.emptyBody')}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href="/start" className={buttonVariants({ variant: 'primary' })}>
                {t('v2.today.start')}
              </Link>
              <Link href="/search" className={buttonVariants({ variant: 'secondary' })}>
                {t('ui.nav.newSearch')}
              </Link>
            </div>
          </div>
        ) : null}
        <Gate loading={q.loading} error={q.error} unavailable={false} reload={q.reload} art="inbox">
          {q.unavailable ? null : items.length === 0 ? (
            <Panel>
              <EmptyState
                art="inbox"
                title={t('v2.today.empty')}
                action={
                  hasMissions ? null : (
                    <>
                      <Link href="/start" className={buttonVariants({ variant: 'primary' })}>
                        {t('v2.today.start')}
                      </Link>
                      <Link
                        href="/missions/new"
                        className={buttonVariants({ variant: 'secondary' })}
                      >
                        {t('v2.today.createMission')}
                      </Link>
                    </>
                  )
                }
              >
                {hasMissions ? t('v2.today.emptyMissions') : t('v2.today.emptyBody')}
              </EmptyState>
            </Panel>
          ) : (
            <>
              {level === 'guided' ? (
                <p className="flex items-start gap-2.5 rounded-md border border-line bg-surface px-3.5 py-2.5 text-copy-14 text-ink-2">
                  <Lightbulb
                    className="mt-0.5 size-4 shrink-0 text-accent-text"
                    strokeWidth={1.75}
                    aria-hidden
                  />
                  <span>
                    <b className="font-semibold text-ink">{t('v2.today.tip')} · </b>
                    {t('v2.today.tips.first')}
                  </span>
                </p>
              ) : null}
              <ol className="relative grid overflow-hidden rounded-lg border border-line bg-surface">
                <AnimatePresence initial={false}>
                  {visible.map((it, i) => {
                    const expanded = open === it.id;
                    const email = /mail/i.test(it.channel ?? '');
                    return (
                      <motion.li
                        key={it.id}
                        layout={!reduce}
                        initial={false}
                        exit={reduce ? { opacity: 0 } : { opacity: 0, x: 24 }}
                        transition={{ duration: 0.24 }}
                        className="border-b border-line last:border-b-0"
                      >
                        <div className="grid grid-cols-[36px_minmax(0,1fr)] gap-x-3 px-4 py-3.5 sm:grid-cols-[40px_minmax(0,1fr)_auto]">
                          <span
                            aria-label={t('v2.today.priority')}
                            className={cn(
                              'mt-0.5 grid size-8 place-items-center rounded-full border text-label-13 font-semibold tnum',
                              i === 0
                                ? 'border-accent bg-accent text-on-accent'
                                : 'border-line-strong text-ink-2',
                            )}
                          >
                            {i + 1}
                          </span>
                          <button
                            type="button"
                            aria-expanded={expanded}
                            aria-controls={`today-${it.id}`}
                            onClick={() => setOpen(expanded ? null : it.id)}
                            className="grid min-w-0 gap-1 text-left"
                          >
                            <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                              <span className="truncate text-label-14 font-semibold text-ink">
                                {it.name}
                              </span>
                              {it.countryCode ? <CountryCode code={it.countryCode} /> : null}
                              {it.city ? (
                                <span className="text-label-12 font-normal text-ink-3">
                                  {it.city}
                                </span>
                              ) : null}
                            </span>
                            <span className="text-copy-14 text-ink-2">{it.reason}</span>
                            <span className="flex flex-wrap items-center gap-2 pt-0.5">
                              {it.signal && it.signal.label !== it.reason ? (
                                <span className="inline-flex items-center gap-1.5 text-label-12 text-accent-text">
                                  <Radio className="size-3.5" strokeWidth={1.75} aria-hidden />
                                  {it.signal.label}
                                </span>
                              ) : null}
                              <ChannelTag channel={it.channel} />
                              {level === 'expert' && it.mission ? (
                                <Badge tone="outline">{it.mission.name}</Badge>
                              ) : null}
                              {level === 'expert' ? (
                                <span className="text-label-12 font-normal text-ink-3 tnum">
                                  {t('v2.today.priority')} {fmt.n(it.priority)}
                                </span>
                              ) : null}
                            </span>
                          </button>
                          <ChevronDown
                            aria-hidden
                            strokeWidth={1.75}
                            className={cn(
                              'mt-1.5 hidden size-4 text-ink-3 transition-transform duration-200 sm:block',
                              expanded && 'rotate-180',
                            )}
                          />
                        </div>
                        {expanded ? (
                          <div
                            id={`today-${it.id}`}
                            className="grid gap-3 border-t border-dashed border-line bg-canvas/60 px-4 py-3.5 sm:pl-[68px]"
                          >
                            <div>
                              <p className="mb-1.5 text-label-12 text-ink-3">
                                {t('v2.today.message')}
                              </p>
                              {it.draft ? (
                                <div className="rounded-md border border-line bg-surface px-3.5 py-3 text-copy-14">
                                  {it.draft.subject ? (
                                    <p className="mb-2 font-semibold">{it.draft.subject}</p>
                                  ) : null}
                                  <p className="whitespace-pre-line text-ink-2">{it.draft.body}</p>
                                </div>
                              ) : (
                                <p className="text-copy-14 text-ink-3">{t('v2.today.noMessage')}</p>
                              )}
                            </div>
                            {level === 'guided' && !email ? (
                              <p className="text-label-13 font-normal text-ink-2">
                                {t('v2.today.tips.phone')}
                              </p>
                            ) : null}
                            <div className="flex flex-wrap gap-2">
                              {email && it.draft ? (
                                <Button variant="primary" onClick={() => setSendFor(it)}>
                                  <Mail className="size-4" strokeWidth={1.75} aria-hidden />
                                  {t('v2.mail.send')}
                                </Button>
                              ) : null}
                              {it.draft ? (
                                <CopyButton
                                  value={[it.draft.subject, it.draft.body]
                                    .filter(Boolean)
                                    .join('\n\n')}
                                  label={t('v2.today.actions.copy')}
                                  done={t('v2.today.toasts.copy')}
                                  className="h-8"
                                />
                              ) : null}
                              <Button
                                variant={email && it.draft ? 'secondary' : 'ink'}
                                onClick={() => void act(it, 'contacted')}
                              >
                                <Check className="size-4" strokeWidth={2} aria-hidden />
                                {t('v2.today.actions.contact')}
                              </Button>
                              <Button variant="ghost" onClick={() => void act(it, 'snooze')}>
                                <CalendarClock className="size-4" strokeWidth={1.75} aria-hidden />
                                {t('v2.today.actions.snooze')}
                              </Button>
                              <Button variant="ghost" onClick={() => setSkipFor(it)}>
                                <X className="size-4" strokeWidth={1.75} aria-hidden />
                                {t('v2.today.actions.skip')}
                              </Button>
                              <Link
                                href={`/prospects?open=${encodeURIComponent(it.prospectId)}`}
                                className={cn(
                                  buttonVariants({ variant: 'link' }),
                                  'ml-auto self-center',
                                )}
                              >
                                {t('v2.today.actions.open')}
                              </Link>
                            </div>
                          </div>
                        ) : null}
                      </motion.li>
                    );
                  })}
                </AnimatePresence>
              </ol>
            </>
          )}
        </Gate>
      </section>

      {aside ? (
        <aside className="grid content-start gap-4">
          <MissionsMini missions={missions} />
          <AlertsPanel alerts={q.data?.alerts} unavailable={q.unavailable} />
        </aside>
      ) : null}

      <SkipDialog
        item={skipFor}
        onClose={() => setSkipFor(null)}
        onSkip={(it, reason) => {
          setSkipFor(null);
          void act(it, 'skip', reason);
        }}
      />
      {sendFor?.draft ? (
        <SendDialog
          open={!!sendFor}
          onOpenChange={(o) => !o && setSendFor(null)}
          prospectId={sendFor.prospectId}
          subject={sendFor.draft.subject}
          body={sendFor.draft.body}
          onSent={() => {
            const it = sendFor;
            setSendFor(null);
            void act(it, 'contacted');
          }}
        />
      ) : null}
    </div>
  );
}

function SkipDialog({
  item,
  onClose,
  onSkip,
}: {
  item: TodayItem | null;
  onClose: () => void;
  onSkip: (item: TodayItem, reason: string) => void;
}) {
  const t = useT();
  const [reason, setReason] = React.useState<string>('not_fit');
  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('v2.today.skipTitle')}</DialogTitle>
          <DialogDescription>{t('v2.today.skipHint')}</DialogDescription>
        </DialogHeader>
        <fieldset className="grid gap-1.5">
          <legend className="sr-only">{t('v2.today.skipTitle')}</legend>
          {SKIP.map((r) => (
            <label
              key={r}
              className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-md border border-line px-3 text-copy-14 has-[:checked]:border-ink"
            >
              <input
                type="radio"
                name="skip-reason"
                value={r}
                checked={reason === r}
                onChange={() => setReason(r)}
                className="accent-[var(--ink)]"
              />
              {t(`v2.today.skipReasons.${r}`)}
            </label>
          ))}
        </fieldset>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            {t('v2.today.cancel')}
          </Button>
          <Button variant="ink" onClick={() => item && onSkip(item, reason)}>
            {t('v2.today.confirmSkip')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MissionsMini({ missions }: { missions: ReturnType<typeof useV2<{ items: Mission[] }>> }) {
  const t = useT();
  const fmt = useFormat();
  const rel = useRelative();
  return (
    <Panel aria-labelledby="h-today-missions">
      <PanelHeader>
        <PanelTitle id="h-today-missions">{t('v2.today.missionsPanel')}</PanelTitle>
        <Link
          href="/missions"
          className={cn(buttonVariants({ variant: 'link' }), 'ml-auto text-label-13')}
        >
          {t('v2.today.allMissions')}
        </Link>
      </PanelHeader>
      {missions.loading ? (
        <div className="h-24" aria-busy="true" />
      ) : missions.unavailable ? (
        <NotYet art="flow" className="py-6" />
      ) : (missions.data?.items ?? []).length === 0 ? (
        <div className="grid gap-3 p-4">
          <p className="text-copy-14 text-ink-2">{t('v2.missions.emptyBody')}</p>
          <Link href="/missions/new" className={buttonVariants({ variant: 'secondary' })}>
            {t('v2.missions.new')}
          </Link>
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {missions.data!.items.slice(0, 5).map((m) => (
            <li key={m.id}>
              <Link
                href={`/missions/${encodeURIComponent(m.id)}`}
                className="grid gap-1.5 px-4 py-3 hover:bg-hover"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-label-14 font-medium">{m.name}</span>
                  <MissionStatusBadge status={m.status} />
                </span>
                <span className="block h-1 overflow-hidden rounded-full bg-sunken" aria-hidden>
                  <span
                    className="block h-full rounded-full bg-ink"
                    style={{
                      width: `${Math.min(100, (m.creditsUsed / Math.max(1, m.creditCap)) * 100)}%`,
                    }}
                  />
                </span>
                <span className="flex justify-between text-label-12 font-normal text-ink-3 tnum">
                  <span>
                    {t('v2.missions.detail.used', {
                      used: fmt.n(m.creditsUsed),
                      cap: fmt.n(m.creditCap),
                    })}
                  </span>
                  {m.nextRunAt && m.status === 'active' ? (
                    <span>{rel(m.nextRunAt, fmt.tag)}</span>
                  ) : null}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function AlertsPanel({
  alerts,
  unavailable,
}: {
  alerts?: TodayResult['alerts'];
  unavailable: boolean;
}) {
  const t = useT();
  const fmt = useFormat();
  const rel = useRelative();
  if (unavailable) return null;
  return (
    <Panel aria-labelledby="h-today-alerts">
      <PanelHeader>
        <BellRing className="size-4 text-ink-3" strokeWidth={1.75} aria-hidden />
        <PanelTitle id="h-today-alerts">{t('v2.today.alerts')}</PanelTitle>
      </PanelHeader>
      {(alerts ?? []).length === 0 ? (
        <p className="px-4 py-3 text-copy-14 text-ink-3">{t('v2.today.noAlerts')}</p>
      ) : (
        <ul className="divide-y divide-line">
          {alerts!.slice(0, 6).map((a) => (
            <li key={a.id} className="grid gap-0.5 px-4 py-3">
              <span className="flex items-baseline justify-between gap-2">
                <span className="text-label-14 font-medium">{a.title}</span>
                <time className="shrink-0 text-label-12 font-normal text-ink-3">
                  {rel(a.at, fmt.tag)}
                </time>
              </span>
              {a.body ? <span className="text-copy-14 text-ink-2">{a.body}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
