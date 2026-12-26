'use client';
import * as React from 'react';
import Link from 'next/link';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as RTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Table2, BarChart3 } from 'lucide-react';
import { Avatar, Button, EmptyState, Panel, Segmented, cn } from '@scoutra/ui';
import { useFormat, useLocale, useT } from '@/lib/i18n/client';
import { useApi } from '@/lib/use-api';
import type { ApiReports } from '@/lib/api-types';
import { usePerm } from './app-provider';

const INK3 = 'var(--ink-3)';
const LINE = 'var(--line)';
const ACCENT = 'var(--accent)';
const MUTED = 'var(--line-strong)';
const tick = { fill: INK3, fontSize: 12 };

function TooltipBox({
  active,
  payload,
  label,
  fmt,
}: {
  active?: boolean;
  payload?: { value: number; name?: string }[];
  label?: string;
  fmt: (v: number) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-sm bg-ink px-2 py-1 text-label-12 text-surface shadow-pop">
      <span className="text-surface/70">{label}</span>{' '}
      <b className="font-semibold tnum">{fmt(payload[0]!.value)}</b>
    </div>
  );
}

/** Carte de graphique : titre = la conclusion, bascule vers une table équivalente. */
function ChartCard({
  title,
  sub,
  table,
  children,
  className,
}: {
  title: string;
  sub: string;
  table: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const t = useT();
  const [asTable, setAsTable] = React.useState(false);
  return (
    <Panel className={cn('flex flex-col', className)}>
      <div className="flex items-start gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[14.5px] font-semibold leading-5">{title}</h2>
          <p className="text-label-12 font-normal text-ink-3">{sub}</p>
        </div>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-pressed={asTable}
          aria-label={asTable ? t('app.common.showChart') : t('app.common.showTable')}
          onClick={() => setAsTable((v) => !v)}
        >
          {asTable ? (
            <BarChart3 aria-hidden strokeWidth={1.75} />
          ) : (
            <Table2 aria-hidden strokeWidth={1.75} />
          )}
        </Button>
      </div>
      <div className="flex-1 px-2 py-3">
        {asTable ? <div className="px-2">{table}</div> : children}
      </div>
    </Panel>
  );
}

function SimpleTable({ head, rows }: { head: [string, string]; rows: [string, string][] }) {
  return (
    <table className="w-full text-copy-14">
      <thead>
        <tr className="border-b border-line text-left text-label-13 text-ink-3">
          <th scope="col" className="py-1.5 font-medium">
            {head[0]}
          </th>
          <th scope="col" className="py-1.5 text-right font-medium">
            {head[1]}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([a, b]) => (
          <tr key={a} className="border-b border-line last:border-0">
            <th scope="row" className="py-1.5 text-left font-normal">
              {a}
            </th>
            <td className="py-1.5 text-right tnum">{b}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function AnalyticsView() {
  const t = useT();
  const fmt = useFormat();
  const { can } = usePerm();
  const [range, setRange] = React.useState<'7' | '30' | '90'>('90');
  const reports = useApi<ApiReports>(`/api/reports?range=${range}d`);
  const locale = useLocale();
  const rep: ApiReports = reports.data ?? {
    range: { days: 0, since: '' },
    scope: 'own',
    funnel: [],
    channels: [],
    countries: [],
    weekly: [],
    credits: [],
  };
  const weekly = rep.weekly.map((w) => ({
    ...w,
    w: new Date(w.week).toLocaleDateString(fmt.tag, { day: '2-digit', month: '2-digit' }),
  }));
  const creditsSeries = rep.credits.map((c) => ({
    ...c,
    d: new Date(c.day).toLocaleDateString(fmt.tag, { day: '2-digit', month: '2-digit' }),
  }));
  const funnel = rep.funnel.map((f) => ({
    name: f.label[locale],
    value: f.n,
    key: f.stage,
  }));
  const channels = [...rep.channels]
    .sort((a, b) => b.rate - a.rate)
    .map((c) => ({ name: t(`app.channels.${c.channel as 'email'}`), value: c.rate }));
  const countries = rep.countries.map((c) => ({ name: fmt.country(c.cc), value: c.n }));
  const isEmpty =
    !!reports.data && !rep.funnel.some((f) => f.n) && !rep.weekly.some((w) => w.delivered);
  const totalDelivered = rep.weekly.reduce((a, w) => a + w.delivered, 0);
  const totalMeetings = rep.weekly.reduce((a, w) => a + w.meetings, 0);
  const totalSent = rep.channels.reduce((a, c) => a + c.sent, 0);
  const totalReplied = rep.channels.reduce((a, c) => a + c.replied, 0);
  const topCountry = [...rep.countries].sort((a, b) => b.n - a.n)[0];
  const barProps = {
    barSize: 10,
    radius: [0, 4, 4, 0] as [number, number, number, number],
    isAnimationActive: false,
  };
  const hbar = (
    data: { name: string; value: number; key?: string }[],
    valueFmt: (v: number) => string,
    highlight: (i: number, d: { key?: string }) => boolean,
  ) => (
    <ResponsiveContainer width="100%" height={Math.max(160, data.length * 30 + 10)}>
      <BarChart
        data={data}
        layout="vertical"
        margin={{ top: 0, right: 56, bottom: 0, left: 8 }}
        barCategoryGap={2}
      >
        <XAxis type="number" hide />
        <YAxis
          type="category"
          dataKey="name"
          width={110}
          tick={tick}
          axisLine={false}
          tickLine={false}
        />
        <RTooltip cursor={{ fill: 'var(--canvas)' }} content={<TooltipBox fmt={valueFmt} />} />
        <Bar dataKey="value" {...barProps}>
          {data.map((d, i) => (
            <Cell key={d.name} fill={highlight(i, d) ? ACCENT : MUTED} />
          ))}
          <LabelList
            dataKey="value"
            position="right"
            formatter={(v) => valueFmt(Number(v))}
            style={{
              fill: 'var(--ink)',
              fontSize: 12,
              fontWeight: 600,
              fontVariantNumeric: 'tabular-nums',
            }}
          />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented<'7' | '30' | '90'>
          label={t('insight.analytics.range')}
          value={range}
          onChange={setRange}
          options={[
            { value: '7', label: t('insight.analytics.d7') },
            { value: '30', label: t('insight.analytics.d30') },
            { value: '90', label: t('insight.analytics.d90') },
          ]}
        />
      </div>
      {reports.error ? (
        <p className="rounded-md bg-bad-soft px-3 py-2 text-copy-14 text-bad">
          {t('crm.loadError')}
        </p>
      ) : null}
      {isEmpty ? (
        <Panel>
          <EmptyState
            art="chart"
            title={t('crm.empty.reports')}
            action={
              <Link
                href="/search"
                className="inline-flex h-9 items-center rounded-md bg-ink px-3 text-label-14 text-surface hover:bg-ink/85"
              >
                {t('ui.nav.newSearch')}
              </Link>
            }
          >
            {t('crm.empty.reportsBody')}
          </EmptyState>
        </Panel>
      ) : (
        <>
          <section
            aria-label={t('home.kpi.label')}
            className="grid grid-cols-2 overflow-hidden rounded-xl border border-line bg-line [gap:1px] lg:grid-cols-4"
          >
            {[
              [t('home.kpi.delivered'), fmt.n(totalDelivered)],
              [t('home.kpi.meetings'), fmt.n(totalMeetings)],
              [t('home.kpi.replyRate'), totalSent ? fmt.pct(totalReplied / totalSent) : '—'],
              [t('ui.analytics.topCountry'), topCountry ? fmt.country(topCountry.cc) : '—'],
            ].map(([label, value]) => (
              <div key={label} className="grid gap-3 bg-surface px-5 py-4">
                <p className="text-label-13 font-normal text-ink-2">{label}</p>
                <p className="t-figure truncate">{value}</p>
              </div>
            ))}
          </section>
          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard
              title={t('insight.analytics.funnelSub')}
              sub={t(`insight.analytics.d${range}`)}
              table={
                <SimpleTable
                  head={[t('insight.analytics.stage'), t('insight.analytics.prospects')]}
                  rows={funnel.map((f) => [f.name, fmt.n(f.value)])}
                />
              }
            >
              {hbar(
                funnel,
                (v) => fmt.n(v),
                (_, d) => d.key === 'replied',
              )}
            </ChartCard>
            <ChartCard
              title={t('insight.analytics.channelSub')}
              sub={t(`insight.analytics.d${range}`)}
              table={
                <SimpleTable
                  head={[t('app.common.channel'), t('insight.analytics.rate')]}
                  rows={channels.map((c) => [c.name, fmt.pct(c.value)])}
                />
              }
            >
              {hbar(
                channels,
                (v) => fmt.pct(v),
                (i) => i === 0,
              )}
            </ChartCard>
            <ChartCard
              title={t('insight.analytics.weeklySub')}
              sub={t(`insight.analytics.d${range}`)}
              table={
                <SimpleTable
                  head={[t('insight.analytics.week'), t('insight.analytics.delivered')]}
                  rows={weekly.map((w) => [w.w, fmt.n(w.delivered)])}
                />
              }
            >
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={weekly} margin={{ top: 8, right: 16, bottom: 0, left: -12 }}>
                  <CartesianGrid vertical={false} stroke={LINE} />
                  <XAxis
                    dataKey="w"
                    tick={tick}
                    axisLine={{ stroke: LINE }}
                    tickLine={false}
                    interval={1}
                  />
                  <YAxis tick={tick} axisLine={false} tickLine={false} width={40} />
                  <RTooltip
                    cursor={{ stroke: MUTED }}
                    content={<TooltipBox fmt={(v) => fmt.n(v)} />}
                  />
                  <Line
                    type="monotone"
                    dataKey="delivered"
                    stroke={ACCENT}
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4, stroke: 'var(--surface)', strokeWidth: 2 }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </ChartCard>
            <ChartCard
              title={t('insight.analytics.countrySub')}
              sub={t(`insight.analytics.d${range}`)}
              table={
                <SimpleTable
                  head={[t('insight.analytics.country'), t('insight.analytics.prospects')]}
                  rows={countries.map((c) => [c.name, fmt.n(c.value)])}
                />
              }
            >
              {hbar(
                countries,
                (v) => fmt.n(v),
                (i) => i < 2,
              )}
            </ChartCard>
            <ChartCard
              className="lg:col-span-2"
              title={t('insight.analytics.creditsSub')}
              sub={t(`insight.analytics.d${range}`)}
              table={
                <SimpleTable
                  head={[t('insight.analytics.day'), t('insight.analytics.credits')]}
                  rows={creditsSeries.map((c) => [c.d, fmt.n(c.used)])}
                />
              }
            >
              <ResponsiveContainer width="100%" height={180}>
                <LineChart data={creditsSeries} margin={{ top: 8, right: 16, bottom: 0, left: -4 }}>
                  <CartesianGrid vertical={false} stroke={LINE} />
                  <XAxis dataKey="d" tick={tick} axisLine={{ stroke: LINE }} tickLine={false} />
                  <YAxis tick={tick} axisLine={false} tickLine={false} width={48} />
                  <RTooltip
                    cursor={{ stroke: MUTED }}
                    content={<TooltipBox fmt={(v) => fmt.n(v)} />}
                  />
                  <Line
                    type="monotone"
                    dataKey="used"
                    stroke={ACCENT}
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4, stroke: 'var(--surface)', strokeWidth: 2 }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>
          <Panel>
            <div className="border-b border-line px-4 py-3">
              <h2 className="text-[14.5px] font-semibold">{t('insight.analytics.teamTitle')}</h2>
              {!can('report:read_team') ? (
                <p className="text-label-12 font-normal text-ink-3">
                  {t('insight.analytics.teamOwn')}
                </p>
              ) : null}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-copy-14">
                <thead className="bg-sunken text-left text-label-13 text-ink-3">
                  <tr className="h-9">
                    <th scope="col" className="pl-4 font-medium">
                      {t('insight.analytics.colMember')}
                    </th>
                    <th scope="col" className="text-right font-medium">
                      {t('insight.analytics.colProspects')}
                    </th>
                    <th scope="col" className="px-3 font-medium">
                      {t('insight.analytics.colMeetings')}
                    </th>
                    <th scope="col" className="pr-4 text-right font-medium">
                      {t('insight.analytics.colWon')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(rep.members ?? []).map((m) => (
                    <tr key={m.userId} className="h-11 border-t border-line">
                      <th scope="row" className="pl-4 text-left font-medium">
                        <span className="inline-flex items-center gap-2">
                          <Avatar name={m.name} size="sm" />
                          {m.name}
                        </span>
                      </th>
                      <td className="text-right tnum">{m.prospects}</td>
                      <td className="px-3 tnum">{m.meetings}</td>
                      <td className="pr-4 text-right tnum">{m.won}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}
