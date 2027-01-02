'use client';
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Calculator,
  Check,
  CircleDashed,
  Layers,
  Loader2,
  Plus,
  Sparkles,
  Table2,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  Panel,
  Segmented,
  Textarea,
  Tooltip,
  buttonVariants,
  cn,
  toast,
} from '@scoutra/ui';
import { apiSend } from '@/lib/api';
import { useFormat, useLocale, useT } from '@/lib/i18n/client';
import { useApi } from '@/lib/use-api';
import { useLevel } from '@/lib/level';
import {
  V2,
  useV2,
  type CellState,
  type DataTable,
  type TableCell,
  type TableColumn,
} from '@/lib/v2-api';
import { usePerm } from '../app-provider';
import { Gate } from './shared';

const KIND_ICON: Record<TableColumn['kind'], LucideIcon> = {
  field: Table2,
  cascade: Layers,
  ai: Sparkles,
  formula: Calculator,
};
const STATE_ICON: Record<CellState, LucideIcon> = {
  empty: CircleDashed,
  queued: CircleDashed,
  running: Loader2,
  done: Check,
  not_found: X,
  error: AlertCircle,
  unverified: TriangleAlert,
  probable: TriangleAlert,
};
/** Raisons renvoyées par le serveur dans `source` quand une cellule n'a pas été remplie. */
const CELL_REASONS = ['daily_cap', 'cost_guard', 'individual', 'insufficient_credits'] as const;
const SOURCE_NAMES = ['scoutra_index', 'website', 'ai'] as const;

const STATE_TONE: Record<CellState, string> = {
  empty: 'text-ink-3',
  queued: 'text-ink-3',
  running: 'text-accent-text',
  done: 'text-ok',
  not_found: 'text-ink-3',
  error: 'text-bad',
  unverified: 'text-warn',
  probable: 'text-warn',
};

/* ----------------------------------- Liste ----------------------------------- */
export function TablesList() {
  const t = useT();
  const fmt = useFormat();
  const tables = useV2<{ items: DataTable[] }>(V2.tables);
  return (
    <Gate
      loading={tables.loading}
      error={tables.error}
      unavailable={tables.unavailable}
      reload={tables.reload}
      art="list"
    >
      {(tables.data?.items ?? []).length === 0 ? (
        <Panel>
          <EmptyState art="list" title={t('v2.tables.empty')} action={<NewTableButton />}>
            {t('v2.tables.emptyBody')}
          </EmptyState>
        </Panel>
      ) : (
        <Panel>
          <ul className="divide-y divide-line">
            {tables.data!.items.map((x) => (
              <li key={x.id}>
                <Link
                  href={`/tables/${encodeURIComponent(x.id)}`}
                  className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-hover"
                >
                  <Table2 className="size-4 text-ink-3" strokeWidth={1.75} aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-label-14 font-medium">
                    {x.name}
                  </span>
                  <span className="flex gap-1">
                    {x.columns.slice(0, 6).map((c) => {
                      const I = KIND_ICON[c.kind];
                      return (
                        <span
                          key={c.id}
                          title={c.name}
                          className="grid size-6 place-items-center rounded-xs border border-line text-ink-3"
                        >
                          <I className="size-3.5" strokeWidth={1.75} aria-hidden />
                        </span>
                      );
                    })}
                  </span>
                  <span className="w-24 text-right text-label-13 font-normal text-ink-2 tnum">
                    {t('v2.tables.rows', { n: fmt.n(x.rowCount) })}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </Gate>
  );
}

export function NewTableButton() {
  const t = useT();
  const router = useRouter();
  const { can } = usePerm();
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState('');
  const [source, setSource] = React.useState<'prospects' | 'list' | 'mission'>('prospects');
  const [busy, setBusy] = React.useState(false);
  const [sourceId, setSourceId] = React.useState('');
  const lists = useApi<{ items: { id: string; name: string }[] }>(
    open && source === 'list' ? '/api/lists' : null,
  );
  const missions = useApi<{ items: { id: string; name: string }[] }>(
    open && source === 'mission' ? V2.missions : null,
  );
  const options =
    source === 'list'
      ? (lists.data?.items ?? [])
      : source === 'mission'
        ? (missions.data?.items ?? [])
        : [];
  if (!can('prospect:write')) return null;
  const needsId = source !== 'prospects';
  const create = async () => {
    setBusy(true);
    const r = await apiSend<DataTable>(V2.tables, 'POST', {
      name: name.trim(),
      source: needsId ? { type: source, id: sourceId } : { type: source },
    });
    setBusy(false);
    if (r.error)
      return toast(
        r.error.status === 404
          ? t('v2.na.title')
          : r.error.message || t('v2.na.error', { code: r.error.code }),
      );
    toast(t('v2.tables.created'));
    router.push(`/tables/${encodeURIComponent(r.data.id)}`);
  };
  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)}>
        <Plus className="size-4" strokeWidth={1.75} aria-hidden />
        {t('v2.tables.new')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('v2.tables.new')}</DialogTitle>
            <DialogDescription>{t('v2.tables.meta')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field id="tb-name" label={t('v2.tables.name')}>
              <Input maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <div className="grid gap-1.5">
              <p className="text-label-13">{t('v2.tables.source')}</p>
              <Segmented
                label={t('v2.tables.source')}
                value={source}
                onChange={(v) => {
                  setSource(v);
                  setSourceId('');
                }}
                options={[
                  { value: 'prospects', label: t('v2.tables.sourceProspects') },
                  { value: 'list', label: t('v2.tables.sourceList') },
                  { value: 'mission', label: t('v2.tables.sourceMission') },
                ]}
              />
            </div>
            {needsId ? (
              <Field
                id="tb-src"
                label={source === 'list' ? t('v2.tables.sourceList') : t('v2.tables.sourceMission')}
              >
                <select
                  value={sourceId}
                  onChange={(e) => setSourceId(e.target.value)}
                  className="h-9 w-full rounded-md border border-line-strong bg-surface px-2.5 text-copy-14"
                >
                  <option value="">—</option>
                  {options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </Field>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {t('v2.today.cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={busy || !name.trim() || (needsId && !sourceId)}
              onClick={() => void create()}
            >
              {t('v2.tables.create')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* ----------------------------------- Grille ----------------------------------- */
const ROW_H = 40;
const OVERSCAN = 8;

function Cell({ cell, showCost }: { cell?: TableCell; showCost: boolean }) {
  const t = useT();
  const fmt = useFormat();
  const state: CellState = cell?.state ?? 'empty';
  const Icon = STATE_ICON[state];
  const reason =
    state === 'error' || state === 'not_found'
      ? CELL_REASONS.find((r) => r === cell?.source)
      : undefined;
  const source = SOURCE_NAMES.find((s) => s === cell?.source);
  const label = reason
    ? t(`v2.tables.cellReason.${reason}.short`)
    : t(`v2.tables.cellState.${state}`);
  const content =
    state === 'done' || state === 'unverified' || state === 'probable' ? (
      <span className="flex min-w-0 items-center gap-1.5">
        {state === 'unverified' || state === 'probable' ? (
          <Icon
            className={cn('size-3.5 shrink-0', STATE_TONE[state])}
            strokeWidth={2}
            aria-label={label}
          />
        ) : null}
        <span className="truncate">{cell?.value ?? ''}</span>
      </span>
    ) : (
      <span className={cn('flex items-center gap-1.5 text-label-12', STATE_TONE[state])}>
        <Icon
          className={cn('size-3.5 shrink-0', state === 'running' && 'motion-safe:animate-spin')}
          strokeWidth={1.75}
          aria-hidden
        />
        {state === 'empty' ? (
          <span className="sr-only">{label}</span>
        ) : (
          <span className="truncate">{label}</span>
        )}
      </span>
    );
  const tip = reason
    ? t(`v2.tables.cellReason.${reason}.help`)
    : [
        cell?.source
          ? t('v2.tables.cellSource', {
              source: source ? t(`v2.tables.sources.${source}`) : cell.source,
            })
          : null,
        cell?.value && state !== 'done' ? label : null,
      ]
        .filter(Boolean)
        .join(' · ');
  return (
    <div className="flex h-full min-w-0 items-center justify-between gap-2 px-3">
      {tip ? (
        <Tooltip content={tip}>
          {
            <span tabIndex={0} className="min-w-0">
              {content}
            </span>
          }
        </Tooltip>
      ) : (
        content
      )}
      {showCost && cell?.cost ? (
        <span className="shrink-0 text-[11px] text-ink-3 tnum">
          {t('v2.tables.cost', { n: fmt.n(cell.cost, { maximumFractionDigits: 2 }) })}
        </span>
      ) : null}
    </div>
  );
}

export function TableGrid({ id }: { id: string }) {
  const t = useT();
  const fmt = useFormat();
  const { level } = useLevel();
  const { can } = usePerm();
  const tb = useV2<DataTable>(V2.table(id));
  const [addOpen, setAddOpen] = React.useState(false);
  const [estimate, setEstimate] = React.useState<{
    col: TableColumn;
    cells: number;
    low: number;
    high: number;
  } | null>(null);
  const scroller = React.useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = React.useState(0);
  const [height, setHeight] = React.useState(560);
  const canWrite = can('prospect:write');
  const showCost = level === 'expert';

  React.useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [tb.data]);

  // Rafraîchit tant qu'une cellule est en cours (exécution par lots côté serveur).
  const busy = (tb.data?.rows ?? []).some((r) =>
    Object.values(r.cells).some((c) => c.state === 'running' || c.state === 'queued'),
  );
  React.useEffect(() => {
    if (!busy) return;
    const h = window.setInterval(tb.reload, 4000);
    return () => window.clearInterval(h);
  }, [busy, tb.reload]);

  const ask = async (col: TableColumn) => {
    const r = await apiSend<{ cells: number; low: number; high: number }>(
      V2.tableEstimate(id),
      'POST',
      { columnId: col.id },
    );
    if (r.error) return toast(r.error.message || t('v2.na.error', { code: r.error.code }));
    setEstimate({ col, ...r.data });
  };
  const run = async (col: TableColumn, limit?: number) => {
    const r = await apiSend(V2.tableRun(id), 'POST', { columnId: col.id, limit, batchSize: 50 });
    if (r.error) return toast(r.error.message || t('v2.na.error', { code: r.error.code }));
    setEstimate(null);
    toast(t('v2.tables.runStarted'));
    tb.reload();
  };

  return (
    <Gate
      loading={tb.loading}
      error={tb.error}
      unavailable={tb.unavailable}
      reload={tb.reload}
      art="list"
      rows={8}
    >
      {tb.data
        ? (() => {
            const rows = tb.data.rows ?? [];
            const cols = tb.data.columns;
            const template = `56px repeat(${cols.length}, minmax(180px, 1fr))${canWrite ? ' 160px' : ''}`;
            // En-tête et lignes partagent la même largeur minimale : colonnes alignées au défilement.
            const minWidth = 56 + cols.length * 180 + (canWrite ? 160 : 0);
            const first = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN);
            const last = Math.min(rows.length, Math.ceil((scrollTop + height) / ROW_H) + OVERSCAN);
            return (
              <div className="grid gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="t-heading-20">{tb.data.name}</h2>
                  <Badge className="tnum">
                    {t('v2.tables.rows', { n: fmt.n(tb.data.rowCount) })}
                  </Badge>
                  <Link
                    href="/tables"
                    className={cn(buttonVariants({ variant: 'link' }), 'ml-auto')}
                  >
                    {t('v2.tables.back')}
                  </Link>
                </div>
                <div
                  ref={scroller}
                  onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
                  role="grid"
                  aria-label={t('v2.tables.gridLabel', { name: tb.data.name })}
                  aria-rowcount={rows.length + 1}
                  className="max-h-[70vh] overflow-auto rounded-lg border border-line bg-surface"
                >
                  <div
                    style={{ gridTemplateColumns: template, minWidth }}
                    className="sticky top-0 z-10 grid border-b border-line-strong bg-canvas"
                    role="row"
                    aria-rowindex={1}
                  >
                    <div role="columnheader" className="px-3 py-2 text-label-12 text-ink-3">
                      #
                    </div>
                    {cols.map((c) => {
                      const I = KIND_ICON[c.kind];
                      const runnable = (c.kind === 'cascade' || c.kind === 'ai') && canWrite;
                      return (
                        <div
                          key={c.id}
                          role="columnheader"
                          className="flex min-w-0 items-center gap-2 border-l border-line px-3 py-1.5"
                        >
                          <I
                            className="size-3.5 shrink-0 text-ink-3"
                            strokeWidth={1.75}
                            aria-label={t(`v2.tables.columnKinds.${c.kind}`)}
                          />
                          <span className="min-w-0 flex-1 truncate text-label-13 font-semibold">
                            {c.name}
                          </span>
                          {runnable ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-label-12"
                              onClick={() => void ask(c)}
                            >
                              {t('v2.tables.estimate')}
                            </Button>
                          ) : null}
                        </div>
                      );
                    })}
                    {canWrite ? (
                      <div role="columnheader" className="border-l border-line px-2 py-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          className="h-7 w-full text-label-12"
                          onClick={() => setAddOpen(true)}
                        >
                          <Plus className="size-3.5" strokeWidth={1.75} aria-hidden />
                          {t('v2.tables.addColumn')}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                  {rows.length === 0 ? (
                    <p className="px-4 py-6 text-copy-14 text-ink-3">{t('v2.tables.noRows')}</p>
                  ) : (
                    <div style={{ height: rows.length * ROW_H, position: 'relative', minWidth }}>
                      {rows.slice(first, last).map((r, i) => {
                        const idx = first + i;
                        return (
                          <div
                            key={r.id}
                            role="row"
                            aria-rowindex={idx + 2}
                            style={{
                              gridTemplateColumns: template,
                              transform: `translateY(${idx * ROW_H}px)`,
                              height: ROW_H,
                            }}
                            className="absolute inset-x-0 top-0 grid border-b border-line text-copy-14 hover:bg-hover"
                          >
                            <div
                              role="rowheader"
                              className="flex items-center px-3 text-label-12 text-ink-3 tnum"
                            >
                              {idx + 1}
                            </div>
                            {cols.map((c) => (
                              <div
                                key={c.id}
                                role="gridcell"
                                className="min-w-0 border-l border-line"
                              >
                                <Cell cell={r.cells[c.id]} showCost={showCost} />
                              </div>
                            ))}
                            {canWrite ? <div className="border-l border-line" /> : null}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                <ul className="flex flex-wrap gap-x-4 gap-y-1 text-label-12 font-normal text-ink-3">
                  {(Object.keys(STATE_ICON) as CellState[])
                    .filter((s) => s !== 'empty')
                    .map((s) => {
                      const I = STATE_ICON[s];
                      return (
                        <li
                          key={s}
                          className={cn('inline-flex items-center gap-1.5', STATE_TONE[s])}
                        >
                          <I className="size-3.5" strokeWidth={1.75} aria-hidden />
                          {t(`v2.tables.cellState.${s}`)}
                        </li>
                      );
                    })}
                </ul>
                <AddColumnDialog
                  open={addOpen}
                  onOpenChange={setAddOpen}
                  tableId={id}
                  onAdded={tb.reload}
                  fields={cols.filter((c) => c.kind === 'field').map((c) => c.name)}
                />
                <Dialog open={!!estimate} onOpenChange={(o) => !o && setEstimate(null)}>
                  <DialogContent className="max-w-md">
                    <DialogHeader>
                      <DialogTitle>
                        {t('v2.tables.estimateTitle')} · {estimate?.col.name}
                      </DialogTitle>
                      <DialogDescription>
                        {estimate
                          ? t('v2.tables.estimateBody', {
                              cells: fmt.n(estimate.cells),
                              low: fmt.n(estimate.low, { maximumFractionDigits: 1 }),
                              high: fmt.n(estimate.high, { maximumFractionDigits: 1 }),
                            })
                          : ''}
                      </DialogDescription>
                    </DialogHeader>
                    <p className="text-label-12 font-normal text-ink-3">
                      {t('v2.tables.batch', { n: 50 })}
                    </p>
                    <DialogFooter>
                      <Button
                        variant="secondary"
                        onClick={() => estimate && void run(estimate.col, 10)}
                      >
                        {t('v2.tables.testRun')}
                      </Button>
                      <Button variant="primary" onClick={() => estimate && void run(estimate.col)}>
                        {t('v2.tables.run')}
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              </div>
            );
          })()
        : null}
    </Gate>
  );
}

interface Integration {
  code: string;
  name: string | { fr: string; en: string };
  role: string;
  status: 'ready' | 'missing_key' | 'not_configured';
}

function AddColumnDialog({
  open,
  onOpenChange,
  tableId,
  onAdded,
  fields,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  tableId: string;
  onAdded: () => void;
  fields: string[];
}) {
  const t = useT();
  const locale = useLocale();
  const integ = useApi<{ items: Integration[] }>(open ? '/api/integrations' : null);
  const [kind, setKind] = React.useState<TableColumn['kind']>('cascade');
  const [name, setName] = React.useState('');
  const [prompt, setPrompt] = React.useState('');
  const [formula, setFormula] = React.useState('');
  const [chain, setChain] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);
  // Fournisseurs de cascade acceptés par le serveur (docs/api.md, lot 8).
  const providers = (integ.data?.items ?? []).filter(
    (i) => ['scoutra_index', 'website'].includes(i.code) && i.status !== 'not_configured',
  );
  const label = (c: string) => {
    const n = providers.find((p) => p.code === c)?.name ?? c;
    return typeof n === 'string' ? n : n[locale];
  };
  const move = (i: number, d: -1 | 1) =>
    setChain((x) => {
      const y = [...x];
      const j = i + d;
      if (j < 0 || j >= y.length) return y;
      [y[i], y[j]] = [y[j]!, y[i]!];
      return y;
    });
  const valid =
    name.trim() &&
    (kind === 'cascade'
      ? chain.length > 0
      : kind === 'ai'
        ? prompt.trim().length > 5
        : kind === 'formula'
          ? formula.trim()
          : true);
  const submit = async () => {
    setBusy(true);
    const config =
      kind === 'cascade'
        ? { providers: chain }
        : kind === 'ai'
          ? { prompt: prompt.trim() }
          : kind === 'formula'
            ? { formula: formula.trim() }
            : {};
    const r = await apiSend(V2.tableColumns(tableId), 'POST', { name: name.trim(), kind, config });
    setBusy(false);
    if (r.error) return toast(r.error.message || t('v2.na.error', { code: r.error.code }));
    toast(t('v2.tables.addedColumn'));
    onOpenChange(false);
    setName('');
    onAdded();
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('v2.tables.addColumn')}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <p className="text-label-13">{t('v2.tables.columnKind')}</p>
            <Segmented
              label={t('v2.tables.columnKind')}
              value={kind}
              onChange={setKind}
              className="flex-wrap"
              options={(['cascade', 'ai', 'formula', 'field'] as const).map((k) => ({
                value: k,
                label: t(`v2.tables.columnKinds.${k}`),
              }))}
            />
          </div>
          <Field id="col-name" label={t('v2.tables.columnName')}>
            <Input maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          {kind === 'cascade' ? (
            <div className="grid gap-2">
              <p className="text-label-13">{t('v2.tables.providers')}</p>
              <p className="text-label-12 font-normal text-ink-3">{t('v2.tables.providersHint')}</p>
              <ol className="grid gap-1">
                {chain.map((c, i) => (
                  <li
                    key={c}
                    className="flex items-center gap-2 rounded-md border border-line px-2.5 py-1.5 text-copy-14"
                  >
                    <span className="w-5 text-label-12 text-ink-3 tnum">{i + 1}</span>
                    <span className="flex-1">{label(c)}</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-1.5"
                      aria-label={t('v2.tables.moveUp')}
                      onClick={() => move(i, -1)}
                    >
                      <ArrowUp className="size-3.5" strokeWidth={1.75} aria-hidden />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-1.5"
                      aria-label={t('v2.tables.moveDown')}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown className="size-3.5" strokeWidth={1.75} aria-hidden />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-1.5"
                      aria-label={t('v2.tables.removeProvider')}
                      onClick={() => setChain((x) => x.filter((y) => y !== c))}
                    >
                      <X className="size-3.5" strokeWidth={1.75} aria-hidden />
                    </Button>
                  </li>
                ))}
              </ol>
              <div className="flex flex-wrap gap-1.5">
                {providers
                  .filter((p) => !chain.includes(p.code))
                  .map((p) => (
                    <button
                      key={p.code}
                      type="button"
                      onClick={() => setChain((x) => [...x, p.code])}
                      className="inline-flex h-7 items-center gap-1 rounded-sm border border-dashed border-line-strong px-2 text-label-12 text-ink-2 hover:border-ink-3 hover:text-ink"
                    >
                      <Plus className="size-3" strokeWidth={1.75} aria-hidden />
                      {label(p.code)}
                    </button>
                  ))}
              </div>
            </div>
          ) : kind === 'ai' ? (
            <Field id="col-prompt" label={t('v2.tables.prompt')}>
              <Textarea
                rows={3}
                maxLength={600}
                placeholder={t('v2.tables.promptPlaceholder')}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
              />
            </Field>
          ) : kind === 'formula' ? (
            <Field
              id="col-formula"
              label={t('v2.tables.formula')}
              hint={fields.length ? fields.map((f) => `{${f}}`).join(' ') : undefined}
            >
              <Input
                maxLength={300}
                className="font-mono"
                placeholder={t('v2.tables.formulaPlaceholder')}
                value={formula}
                onChange={(e) => setFormula(e.target.value)}
              />
            </Field>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t('v2.today.cancel')}
          </Button>
          <Button variant="primary" disabled={busy || !valid} onClick={() => void submit()}>
            {t('v2.tables.addColumn')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
