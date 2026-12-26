'use client';
import * as React from 'react';
import Link from 'next/link';
import { Plus, Mail, Phone, MessageCircle, CalendarClock } from 'lucide-react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  Panel,
  toast,
  cn,
} from '@scoutra/ui';
import type { MessageKey } from '@scoutra/i18n';
import { useFormat, useT } from '@/lib/i18n/client';
import { apiSend } from '@/lib/api';
import { useSequences } from '@/lib/use-refs';
import { usePerm } from '../app-provider';
import { Loading, err } from './shared';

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
            <header className="grid gap-4 border-b border-line px-5 py-5">
              <div className="flex flex-wrap items-center gap-3">
                <h2 id="h-seq" className="t-heading-20">
                  {seq.name}
                </h2>
                <Badge className="ml-auto">{seq.status}</Badge>
              </div>
              <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-line bg-line">
                {[
                  [t('ui.sequences.enrolled'), fmt.n(seq.enrolled)],
                  [t('ui.sequences.active'), fmt.n(seq.active)],
                  [t('ui.sequences.replyRate'), fmt.pct(seq.replyRate)],
                ].map(([label, v]) => (
                  <div key={label} className="bg-canvas px-4 py-3">
                    <dt className="text-label-12 font-normal text-ink-3">{label}</dt>
                    <dd className="t-figure text-[24px] leading-7">{v}</dd>
                  </div>
                ))}
              </dl>
            </header>
            <ol className="relative px-5 py-6" aria-label={t('ui.sequences.steps')}>
              <span
                aria-hidden
                className="absolute bottom-10 left-[39px] top-10 w-0 border-l border-dashed border-line-strong"
              />
              {seq.steps.map((s, i) => {
                const Icon = seqIcon[s.channel] ?? CalendarClock;
                const gap = i === 0 ? s.day : s.day - (seq.steps[i - 1]?.day ?? 0);
                return (
                  <li
                    key={i}
                    className="relative grid grid-cols-[40px_minmax(0,1fr)] gap-4 pb-5 last:pb-0"
                  >
                    <span
                      className={cn(
                        'relative z-10 grid size-10 place-items-center rounded-full border bg-surface',
                        i === 0
                          ? 'border-accent text-accent-text'
                          : 'border-line-strong text-ink-2',
                      )}
                    >
                      <Icon className="size-4" strokeWidth={1.75} aria-hidden />
                    </span>
                    <div className="grid gap-2">
                      <p className="text-label-12 font-normal text-ink-3 tnum">
                        {i === 0
                          ? t('ui.sequences.dayStart', { n: s.day })
                          : t('ui.sequences.after', { n: gap })}
                      </p>
                      <div className="rounded-lg border border-line bg-surface px-4 py-3 shadow-[0_1px_1px_rgba(0,0,0,0.03)]">
                        <p className="text-label-14 font-semibold">{s.title}</p>
                        <p className="mt-1 flex flex-wrap gap-1.5">
                          <Badge tone="outline">{t(`crm.stepKinds.${s.kind}`)}</Badge>
                          <Badge tone="outline">
                            {t(`app.channels.${s.channel}` as MessageKey)}
                          </Badge>
                          <Badge tone="outline" className="tnum">
                            {t('work.sequences.step', { n: s.day })}
                          </Badge>
                        </p>
                      </div>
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
