'use client';
import * as React from 'react';
import {
  Badge,
  Button,
  EmptyState,
  Input,
  Label,
  Panel,
  PanelHeader,
  PanelTitle,
  Segmented,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
  toast,
} from '@scoutra/ui';
import type { MessageKey } from '@scoutra/i18n';
import { useFormat, useT } from '@/lib/i18n/client';
import { apiSend } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import { usePerm } from './app-provider';
import { ProspectPanel } from './prospect-panel';

interface Accuracy {
  judged: number;
  correct: number;
  minimum: number;
  rate: number | null;
  interval: { low: number; high: number } | null;
}
interface Row {
  key: string;
  contacts: number;
  verified: number;
  probable: number;
  unverified: number;
  invalid: number;
  bounced: number;
  ageDays: number | null;
}
interface Overview {
  delivered: number;
  bounces: number;
  duplicatesAvoided: number;
  mergedByMatching: number;
  closedPlaces: number;
  staleDays: number;
  stale: number;
  total: Row;
  bySource: Row[];
  byCountry: Row[];
  byCategory: Row[];
  accuracy: Accuracy;
  samples: {
    id: string;
    createdAt: string;
    size: number;
    pending: number;
    accuracy: Accuracy;
  }[];
}

const LEVELS = [
  { key: 'verified', bar: 'bg-ok' },
  { key: 'probable', bar: 'bg-warn' },
  { key: 'unverified', bar: 'bg-line-strong' },
  { key: 'invalid', bar: 'bg-bad' },
] as const;

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="min-w-0 px-4 py-3">
      <dt className="text-label-13 text-ink-3">{label}</dt>
      <dd className="t-figure tnum">{value}</dd>
      {note ? <dd className="text-label-12 font-normal text-ink-3">{note}</dd> : null}
    </div>
  );
}

/** Relevé de vérification : une seule barre, chaque niveau avec son nombre. */
function Levels({ total }: { total: Row }) {
  const t = useT();
  const fmt = useFormat();
  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>{t('quality.page.levelsTitle')}</PanelTitle>
        <span className="ml-auto text-label-12 text-ink-3 tnum">
          {t('quality.page.levelsCount', { n: fmt.n(total.contacts) })}
        </span>
      </PanelHeader>
      <div className="grid gap-3 p-4">
        <div className="flex h-3 gap-px overflow-hidden rounded-[3px] bg-sunken" aria-hidden>
          {LEVELS.map((l) =>
            total[l.key] ? (
              <i
                key={l.key}
                className={cn('h-full', l.bar)}
                style={{ width: `${(total[l.key] / Math.max(1, total.contacts)) * 100}%` }}
              />
            ) : null,
          )}
        </div>
        <ul className="flex flex-wrap gap-x-6 gap-y-1 text-copy-14">
          {LEVELS.map((l) => (
            <li key={l.key} className="flex items-center gap-2">
              <i className={cn('size-2.5 rounded-[2px]', l.bar)} aria-hidden />
              {t(`quality.levels.${l.key}`)}
              <b className="font-semibold tnum">
                {fmt.pct(total[l.key] / Math.max(1, total.contacts))}
              </b>
              <span className="text-label-12 text-ink-3 tnum">{fmt.n(total[l.key])}</span>
            </li>
          ))}
        </ul>
        <p className="text-label-12 font-normal text-ink-3">{t('quality.page.levelsHelp')}</p>
      </div>
    </Panel>
  );
}

/** Pas de pourcentage tant que l'échantillon est insuffisant. */
function AccuracyPanel({ a }: { a: Accuracy }) {
  const t = useT();
  const fmt = useFormat();
  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>{t('quality.page.accuracyTitle')}</PanelTitle>
      </PanelHeader>
      <div className="grid gap-2 p-4">
        {a.rate !== null && a.interval ? (
          <>
            <p className="t-figure tnum">{fmt.pct(a.rate)}</p>
            <p className="text-copy-14 text-ink-2">
              {t('quality.page.accuracyInterval', {
                low: fmt.pct(a.interval.low),
                high: fmt.pct(a.interval.high),
                judged: a.judged,
              })}
            </p>
          </>
        ) : (
          <>
            <p className="t-figure tnum">
              {t('quality.page.accuracyProgress', { judged: a.judged, minimum: a.minimum })}
            </p>
            <div className="h-1.5 rounded-full bg-sunken" aria-hidden>
              <i
                className="block h-full rounded-full bg-accent"
                style={{ width: `${Math.min(100, (a.judged / a.minimum) * 100)}%` }}
              />
            </div>
            <p className="text-copy-14 text-ink-2">
              {t('quality.page.accuracyPending', { minimum: a.minimum })}
            </p>
          </>
        )}
      </div>
    </Panel>
  );
}

function Breakdown({ data }: { data: Overview }) {
  const t = useT();
  const fmt = useFormat();
  const [by, setBy] = React.useState<'source' | 'country' | 'category'>('source');
  const rows = { source: data.bySource, country: data.byCountry, category: data.byCategory }[by];
  const name = (k: string) =>
    k === '?' || !k
      ? t('quality.page.unknownKey')
      : by === 'country'
        ? fmt.country(k)
        : k.replace(/_/g, ' ');
  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>{t('quality.page.breakdown')}</PanelTitle>
        <Segmented
          size="sm"
          className="ml-auto"
          label={t('quality.page.breakdown')}
          value={by}
          onChange={setBy}
          options={(['source', 'country', 'category'] as const).map((v) => ({
            value: v,
            label: t(`quality.page.by.${v}`),
          }))}
        />
      </PanelHeader>
      <Table>
        <TableHeader>
          <TableRow>
            {(['name', 'contacts', 'verified', 'bounced', 'age'] as const).map((c) => (
              <TableHead key={c} className={c === 'name' ? 'text-left' : 'text-right'}>
                {t(`quality.page.cols.${c}`)}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.key}>
              <TableCell>{name(r.key)}</TableCell>
              <TableCell className="text-right tnum">{fmt.n(r.contacts)}</TableCell>
              <TableCell className="text-right tnum">
                {fmt.pct(r.verified / Math.max(1, r.contacts))}
              </TableCell>
              <TableCell className="text-right tnum">{fmt.n(r.bounced)}</TableCell>
              <TableCell className="text-right tnum">
                {r.ageDays === null ? '—' : t('quality.page.days', { n: r.ageDays })}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Panel>
  );
}

interface Journal {
  items: {
    id: string;
    name: string;
    channel: 'email' | 'phone';
    status: string;
    credits: number;
    at: string;
  }[];
  policy: { windowDays: number; capCredits: number; refundedCredits: number };
}

function Bounces({ onReported }: { onReported: () => void }) {
  const t = useT();
  const fmt = useFormat();
  const { can } = usePerm();
  const journal = useApi<Journal>('/api/bounces');
  const [channel, setChannel] = React.useState<'email' | 'phone'>('email');
  const [value, setValue] = React.useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await apiSend<{ results: { status: string; credits: number }[] }>(
      '/api/bounces',
      'POST',
      { channel, value: value.trim() },
    );
    if (r.error) return toast(r.error.message || t('auth.errors.unknown'));
    const credits = r.data.results.reduce((s, x) => s + x.credits, 0);
    const first = r.data.results[0];
    toast(
      !first
        ? t('quality.bounce.none')
        : credits
          ? t('quality.bounce.refunded', { credits })
          : t(`quality.bounce.status.${first.status}` as MessageKey),
    );
    if (first) setValue('');
    journal.reload();
    onReported();
  };
  const policy = journal.data?.policy;
  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>{t('quality.page.report')}</PanelTitle>
      </PanelHeader>
      <div className="grid gap-3 p-4">
        {policy ? (
          <p className="text-copy-14 text-ink-2">
            {t('quality.page.reportHelp', { days: policy.windowDays })}{' '}
            {t('quality.page.allowance', {
              used: fmt.n(policy.refundedCredits),
              cap: fmt.n(policy.capCredits),
            })}
          </p>
        ) : null}
        {can('prospect:write') ? (
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => void submit(e)}>
            <Segmented
              label={t('quality.page.reportChannel')}
              value={channel}
              onChange={setChannel}
              options={(['email', 'phone'] as const).map((v) => ({
                value: v,
                label: t(`quality.page.${v}`),
              }))}
            />
            <div className="grid min-w-48 flex-1 gap-1">
              <Label htmlFor="bounce-value" className="sr-only">
                {t('quality.page.reportValue')}
              </Label>
              <Input
                id="bounce-value"
                type={channel === 'email' ? 'email' : 'tel'}
                placeholder={t('quality.page.reportValue')}
                value={value}
                maxLength={320}
                required
                minLength={3}
                onChange={(e) => setValue(e.target.value)}
              />
            </div>
            <Button type="submit">{t('quality.page.send')}</Button>
          </form>
        ) : null}
        <h3 className="t-heading-16">{t('quality.page.journal')}</h3>
        {!journal.data?.items.length ? (
          <p className="text-copy-14 text-ink-3">{t('quality.page.journalEmpty')}</p>
        ) : (
          <ul className="divide-y divide-line rounded-md border border-line text-copy-14">
            {journal.data.items.slice(0, 10).map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-x-3 px-3 py-2">
                <span className="min-w-0 flex-1 truncate">{b.name}</span>
                <span className="text-label-12 text-ink-3">{t(`quality.page.${b.channel}`)}</span>
                <Badge tone="outline">{t(`quality.bounce.status.${b.status}` as MessageKey)}</Badge>
                <span className="text-label-12 text-ink-3">
                  {new Date(b.at).toLocaleDateString(fmt.tag)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

interface SampleDetail {
  items: {
    id: string;
    prospectId: string;
    name: string;
    city: string | null;
    country: string;
    website: string | null;
    verdict: 'correct' | 'incorrect' | 'unknown' | null;
  }[];
}

function SampleItems({
  id,
  onOpen,
  onChange,
}: {
  id: string;
  onOpen: (prospectId: string) => void;
  onChange: () => void;
}) {
  const t = useT();
  const { can } = usePerm();
  const detail = useApi<SampleDetail>(`/api/quality/samples/${id}`);
  const mark = async (itemId: string, verdict: string) => {
    const r = await apiSend(`/api/quality/samples/${id}`, 'PATCH', { itemId, verdict });
    if (r.error) return toast(r.error.message || t('auth.errors.unknown'));
    detail.reload();
    onChange();
  };
  if (!detail.data) return <Skeleton className="mx-4 my-3 h-16" />;
  return (
    <ul className="max-h-[420px] divide-y divide-line overflow-y-auto border-t border-line text-copy-14">
      {detail.data.items.map((i) => (
        <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
          <span className="min-w-40 flex-1">
            <span className="block truncate font-medium">{i.name}</span>
            <span className="block truncate text-label-12 text-ink-3">
              {[i.city, i.country, i.website].filter(Boolean).join(', ')}
            </span>
          </span>
          <Button size="sm" variant="ghost" onClick={() => onOpen(i.prospectId)}>
            {t('quality.page.see')}
          </Button>
          <div role="group" aria-label={i.name} className="flex gap-1">
            {(['correct', 'incorrect', 'unknown'] as const).map((v) => (
              <Button
                key={v}
                size="sm"
                variant={i.verdict === v ? 'primary' : 'secondary'}
                aria-pressed={i.verdict === v}
                disabled={!can('quality:manage')}
                onClick={() => void mark(i.id, v)}
              >
                {t(`quality.page.verdict.${v}`)}
              </Button>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Samples({ data, reload }: { data: Overview; reload: () => void }) {
  const t = useT();
  const fmt = useFormat();
  const { can } = usePerm();
  const [open, setOpen] = React.useState<string | null>(null);
  const [record, setRecord] = React.useState<string | null>(null);
  const draw = async () => {
    const r = await apiSend<{ id: string; size: number }>('/api/quality/samples', 'POST', {
      size: 50,
    });
    if (r.error) return toast(r.error.message || t('auth.errors.unknown'));
    toast(t('quality.page.drawn', { n: r.data.size }));
    setOpen(r.data.id);
    reload();
  };
  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>{t('quality.page.samples')}</PanelTitle>
        {can('quality:manage') ? (
          <Button className="ml-auto" variant="primary" onClick={() => void draw()}>
            {t('quality.page.draw')}
          </Button>
        ) : null}
      </PanelHeader>
      <p className="px-4 py-3 text-copy-14 text-ink-2">{t('quality.page.samplesHelp')}</p>
      {data.samples.map((s) => (
        <div key={s.id} className="border-t border-line">
          <div className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-copy-14">
            <span className="min-w-0 flex-1 font-medium">
              {t('quality.page.sample', {
                date: new Date(s.createdAt).toLocaleDateString(fmt.tag),
              })}
            </span>
            <span className="text-label-12 text-ink-3 tnum">
              {t('quality.page.sampleState', { pending: s.pending, size: s.size })}
            </span>
            <Button
              size="sm"
              aria-expanded={open === s.id}
              onClick={() => setOpen(open === s.id ? null : s.id)}
            >
              {open === s.id ? t('quality.page.closeSample') : t('quality.page.open')}
            </Button>
          </div>
          {open === s.id ? <SampleItems id={s.id} onOpen={setRecord} onChange={reload} /> : null}
        </div>
      ))}
      <ProspectPanel id={record} onClose={() => setRecord(null)} />
    </Panel>
  );
}

export function QualityView() {
  const t = useT();
  const fmt = useFormat();
  const overview = useApi<Overview>('/api/quality');
  const data = overview.data;
  if (!data)
    return overview.error ? (
      <p className="text-copy-14 text-bad">{t('crm.loadError')}</p>
    ) : (
      <div className="grid gap-4" aria-busy="true">
        <Skeleton className="h-20" />
        <Skeleton className="h-40" />
      </div>
    );
  if (!data.delivered)
    return (
      <Panel>
        <EmptyState title={t('quality.page.empty')}>{t('quality.page.emptyHelp')}</EmptyState>
      </Panel>
    );
  return (
    <div className="grid gap-4">
      <Panel>
        <dl className="grid divide-line sm:grid-cols-2 sm:divide-x xl:grid-cols-4">
          <Figure
            label={t('quality.page.delivered')}
            value={fmt.n(data.delivered)}
            note={
              data.closedPlaces ? t('quality.page.closed', { n: data.closedPlaces }) : undefined
            }
          />
          <Figure label={t('quality.page.bounces')} value={fmt.n(data.bounces)} />
          <Figure
            label={t('quality.page.age')}
            value={
              data.total.ageDays === null ? '—' : t('quality.page.days', { n: data.total.ageDays })
            }
            note={t('quality.page.stale', { n: data.stale, days: data.staleDays })}
          />
          <Figure
            label={t('quality.page.duplicates')}
            value={fmt.n(data.duplicatesAvoided)}
            note={
              data.mergedByMatching
                ? t('quality.page.merged', { n: data.mergedByMatching })
                : undefined
            }
          />
        </dl>
      </Panel>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Levels total={data.total} />
        <AccuracyPanel a={data.accuracy} />
      </div>
      <Breakdown data={data} />
      <Samples data={data} reload={overview.reload} />
      <Bounces onReported={overview.reload} />
    </div>
  );
}
