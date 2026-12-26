'use client';
import * as React from 'react';
import Link from 'next/link';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { LayoutGroup, motion } from 'motion/react';
import {
  Avatar,
  CountryCode,
  EmptyState,
  Panel,
  Score,
  Segmented,
  SkeletonRows,
  buttonVariants,
  cn,
  toast,
} from '@scoutra/ui';
import { useFormat, useLocale, useT } from '@/lib/i18n/client';
import { apiSend } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import type { ApiPipeline } from '@/lib/api-types';
import { ProspectPanel } from './prospect-panel';
import { useApp, usePerm } from './app-provider';

type Stage = ApiPipeline['stages'][number];
type Item = Stage['items'][number];

function Card({
  p,
  stageLabel,
  onOpen,
  onMove,
  canMove,
  overlay,
}: {
  p: Item;
  stageLabel: string;
  onOpen?: () => void;
  onMove?: (dir: -1 | 1) => void;
  canMove: boolean;
  overlay?: boolean;
}) {
  const t = useT();
  const fmt = useFormat();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: p.id,
    disabled: !canMove || overlay,
  });
  return (
    <div
      ref={overlay ? undefined : setNodeRef}
      {...(overlay ? {} : listeners)}
      {...(overlay ? {} : attributes)}
      role="button"
      tabIndex={0}
      aria-label={t('work.pipeline.cardLabel', {
        name: p.displayName,
        org: p.city ?? '',
        score: p.score ?? '—',
        stage: stageLabel,
      })}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onOpen?.();
        if (canMove && e.key === 'ArrowRight') {
          e.preventDefault();
          onMove?.(1);
        }
        if (canMove && e.key === 'ArrowLeft') {
          e.preventDefault();
          onMove?.(-1);
        }
      }}
      className={cn(
        'grid cursor-grab gap-2 rounded-md border border-line bg-surface p-3 text-left outline-none transition-[border-color] hover:border-line-strong focus-visible:outline-2 focus-visible:outline-accent-text active:cursor-grabbing',
        isDragging && 'opacity-40',
        overlay && 'rotate-[1.5deg] shadow-drag',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-label-14 font-semibold">{p.displayName}</p>
          <p className="truncate text-label-12 font-normal text-ink-3">{p.city ?? '—'}</p>
        </div>
        {p.countryCode ? <CountryCode code={p.countryCode} /> : null}
      </div>
      <div className="flex items-center justify-between gap-2 text-label-12">
        {p.score !== null ? <Score value={p.score} className="text-label-13" /> : <span />}
        <span className="font-semibold tnum">{p.valueAmount ? fmt.money(p.valueAmount) : '—'}</span>
      </div>
      {p.ownerName ? (
        <div className="flex items-center gap-2 border-t border-line pt-2 text-label-12 font-normal text-ink-2">
          <Avatar name={p.ownerName} size="sm" />
          <span className="truncate">{p.ownerName}</span>
        </div>
      ) : null}
    </div>
  );
}

function Column({
  stage,
  total,
  children,
}: {
  stage: Stage;
  total: string;
  children: React.ReactNode;
}) {
  const locale = useLocale();
  const { setNodeRef, isOver } = useDroppable({ id: stage.key });
  return (
    <section
      aria-label={stage.label[locale]}
      className="flex w-[280px] shrink-0 flex-col rounded-lg bg-sunken/70"
    >
      <header className="flex items-center gap-2 px-3 pb-2 pt-3">
        <i
          className={cn(
            'size-2 rounded-full',
            stage.kind === 'won'
              ? 'bg-accent'
              : stage.kind === 'lost'
                ? 'bg-line-strong'
                : 'bg-ink-3',
          )}
          aria-hidden
        />
        <h2 className="text-[14px] font-semibold">{stage.label[locale]}</h2>
        <span className="text-label-12 text-ink-3 tnum">{stage.count}</span>
        <span className="ml-auto text-label-12 text-ink-2 tnum">{total}</span>
      </header>
      <div
        ref={setNodeRef}
        className={cn(
          'grid min-h-24 flex-1 content-start gap-2 rounded-b-lg px-2 pb-2 transition-colors',
          isOver && 'bg-accent-soft',
        )}
      >
        {children}
      </div>
    </section>
  );
}

/** Kanban réel : GET /api/pipeline ; déplacer une carte = PATCH /api/prospects/:id { stage }. */
export function PipelineBoard() {
  const t = useT();
  const fmt = useFormat();
  const locale = useLocale();
  const { user } = useApp();
  const { can } = usePerm();
  const canMove = can('pipeline:write');
  const [owner, setOwner] = React.useState<'all' | 'mine'>('all');
  const pipe = useApi<ApiPipeline>(
    `/api/pipeline?perStage=100${owner === 'mine' ? `&ownerUserId=${user.id}` : ''}`,
  );
  const [stages, setStages] = React.useState<Stage[]>([]);
  React.useEffect(() => {
    if (pipe.data) setStages(pipe.data.stages);
  }, [pipe.data]);
  const [dragId, setDragId] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState<string | null>(null);
  const [live, setLive] = React.useState('');
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
  );
  const all = stages.flatMap((s) => s.items.map((i) => ({ ...i, stage: s.key })));

  const move = async (id: string, to: string) => {
    const from = all.find((p) => p.id === id);
    if (!from || from.stage === to) return;
    const item = stages.find((s) => s.key === from.stage)!.items.find((i) => i.id === id)!;
    // Mise à jour optimiste, annulée si le serveur refuse.
    const prev = stages;
    setStages((ss) =>
      ss.map((s) => ({
        ...s,
        items:
          s.key === from.stage
            ? s.items.filter((i) => i.id !== id)
            : s.key === to
              ? [item, ...s.items]
              : s.items,
        count: s.count + (s.key === to ? 1 : s.key === from.stage ? -1 : 0),
        value:
          s.value +
          (s.key === to
            ? (item.valueAmount ?? 0)
            : s.key === from.stage
              ? -(item.valueAmount ?? 0)
              : 0),
      })),
    );
    const r = await apiSend(`/api/prospects/${id}`, 'PATCH', { stage: to });
    if (r.error) {
      setStages(prev);
      return toast(r.error.message || t('auth.errors.unknown'));
    }
    const msg = t('work.pipeline.moved', {
      name: item.displayName,
      stage: stages.find((s) => s.key === to)?.label[locale] ?? to,
    });
    setLive(msg);
    toast(msg);
  };
  const dragging = all.find((p) => p.id === dragId) ?? null;

  if (pipe.loading && !pipe.data)
    return (
      <Panel>
        <SkeletonRows rows={5} />
      </Panel>
    );
  if (pipe.error)
    return (
      <Panel>
        <EmptyState art="none" title={t('crm.loadError')} />
      </Panel>
    );
  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented<'all' | 'mine'>
          label={t('work.pipeline.filterOwner')}
          value={owner}
          onChange={setOwner}
          options={[
            { value: 'all', label: t('work.pipeline.everyone') },
            { value: 'mine', label: t('work.base.viewMine') },
          ]}
        />
        <p className="text-label-12 font-normal text-ink-3">{t('work.pipeline.moveHint')}</p>
      </div>
      {all.length === 0 ? (
        <Panel>
          <EmptyState
            art="flow"
            title={t('crm.empty.pipeline')}
            action={
              <Link href="/prospects" className={buttonVariants({ variant: 'secondary' })}>
                {t('app.nav.prospects')}
              </Link>
            }
          >
            {t('crm.empty.pipelineBody')}
          </EmptyState>
        </Panel>
      ) : null}
      <p className="sr-only" aria-live="polite">
        {live}
      </p>
      <DndContext
        id="pipeline-dnd"
        sensors={sensors}
        onDragStart={(e) => setDragId(String(e.active.id))}
        onDragEnd={(e: DragEndEvent) => {
          setDragId(null);
          if (e.over) void move(String(e.active.id), String(e.over.id));
        }}
        onDragCancel={() => setDragId(null)}
      >
        <LayoutGroup>
          <div className="-mx-3 flex gap-3 overflow-x-auto px-3 pb-3 sm:-mx-6 sm:px-6">
            {stages.map((s, si) => (
              <Column key={s.key} stage={s} total={fmt.money(s.value)}>
                {s.items.length === 0 ? (
                  <p className="px-1 py-3 text-label-12 font-normal text-ink-3">
                    {t('work.pipeline.empty')}
                  </p>
                ) : null}
                {s.items.map((p) => (
                  <motion.div
                    key={p.id}
                    layout="position"
                    layoutId={p.id}
                    transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                  >
                    <Card
                      p={p}
                      stageLabel={s.label[locale]}
                      canMove={canMove}
                      onOpen={() => setOpen(p.id)}
                      onMove={(dir) => {
                        const next = stages[si + dir];
                        if (next) void move(p.id, next.key);
                      }}
                    />
                  </motion.div>
                ))}
              </Column>
            ))}
          </div>
        </LayoutGroup>
        <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(.2,.7,.2,1)' }}>
          {dragging ? <Card p={dragging} stageLabel="" canMove overlay /> : null}
        </DragOverlay>
      </DndContext>
      <ProspectPanel id={open} onClose={() => setOpen(null)} onChanged={pipe.reload} />
    </div>
  );
}
