'use client';
import * as React from 'react';
import { KanbanSquare, ListPlus, Workflow, UserPlus, Check, Plus } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  Input,
  Panel,
  SkeletonRows,
  toast,
} from '@scoutra/ui';
import { useFormat, useLocale, useT } from '@/lib/i18n/client';
import { apiSend } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import { useLists, useMembers, useSequences, useStages } from '@/lib/use-refs';
import type { ApiProspectRow } from '@/lib/api-types';
import { type Facet } from '../data-table';
import { usePerm } from '../app-provider';

export const tone = { valid: 'ok', risky: 'warn', invalid: 'bad', none: 'none' } as const;

export function BulkButton({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof Check;
  label: string;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-7 items-center gap-1.5 rounded-sm px-2 text-surface/90 hover:bg-surface/10 hover:text-surface max-sm:h-9"
    >
      <Icon className="size-3.5" strokeWidth={1.75} aria-hidden />
      <span className="max-md:sr-only">{label}</span>
    </button>
  );
}

/** Prospects livrés réels (GET /api/prospects) avec rechargement. */
export function useProspects(query = '') {
  return useApi<{ items: ApiProspectRow[] }>(
    `/api/prospects?delivered=true&sort=score&limit=100${query}`,
  );
}

export function Loading({ error, reload }: { error: boolean; reload: () => void }) {
  const t = useT();
  return error ? (
    <Panel>
      <EmptyState
        art="none"
        title={t('crm.loadError')}
        action={<Button onClick={reload}>{t('crm.retry')}</Button>}
      />
    </Panel>
  ) : (
    <Panel>
      <SkeletonRows rows={6} />
    </Panel>
  );
}

/** Actions groupées (POST /api/prospects/bulk) : liste, étape, attribution, séquence, qualification. */
export function useBulk(onDone: () => void) {
  const t = useT();
  const locale = useLocale();
  const { can } = usePerm();
  const lists = useLists(can('prospect:write'));
  const stages = useStages(can('pipeline:write'));
  const sequences = useSequences(can('sequence:enroll'));
  const members = useMembers(can('prospect:assign'));
  const [newList, setNewList] = React.useState<string[] | null>(null);
  const run = async (ids: string[], action: Record<string, unknown>, clear: () => void) => {
    const r = await apiSend<{ affected: number; skipped: number }>('/api/prospects/bulk', 'POST', {
      ids,
      action,
    });
    if (r.error) return toast(r.error.message || t('auth.errors.unknown'));
    toast(t('crm.affected', { n: r.data.affected, skipped: r.data.skipped }));
    clear();
    onDone();
    lists.reload();
  };
  const menu = (
    icon: typeof Check,
    label: string,
    items: { id: string; label: string; action: Record<string, unknown> }[],
    ids: string[],
    clear: () => void,
    extra?: React.ReactNode,
  ) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <span>
          <BulkButton icon={icon} label={label} />
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-h-72 overflow-y-auto">
        <DropdownMenuLabel>{label}</DropdownMenuLabel>
        {items.map((i) => (
          <DropdownMenuItem key={i.id} onSelect={() => void run(ids, i.action, clear)}>
            {i.label}
          </DropdownMenuItem>
        ))}
        {extra}
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const render = (ids: string[], clear: () => void) => (
    <>
      {can('prospect:write')
        ? menu(
            ListPlus,
            t('work.base.bulkList'),
            (lists.data?.items ?? []).map((l) => ({
              id: l.id,
              label: `${l.name} (${l.size})`,
              action: { type: 'add_to_list', listId: l.id },
            })),
            ids,
            clear,
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setNewList(ids)}>
                <Plus strokeWidth={1.75} aria-hidden />
                {t('work.base.newList')}
              </DropdownMenuItem>
            </>,
          )
        : null}
      {can('pipeline:write')
        ? menu(
            KanbanSquare,
            t('work.base.bulkPipeline'),
            stages.map((s) => ({
              id: s.key,
              label: s.label[locale],
              action: { type: 'move_stage', stage: s.key },
            })),
            ids,
            clear,
          )
        : null}
      {can('sequence:enroll')
        ? menu(
            Workflow,
            t('work.base.bulkSequence'),
            (sequences.data?.items ?? []).map((s) => ({
              id: s.id,
              label: s.name,
              action: { type: 'enroll', sequenceId: s.id },
            })),
            ids,
            clear,
          )
        : null}
      {can('prospect:assign')
        ? menu(
            UserPlus,
            t('work.base.bulkAssign'),
            members.map((m) => ({
              id: m.userId,
              label: m.name,
              action: { type: 'assign', ownerUserId: m.userId },
            })),
            ids,
            clear,
          )
        : null}
      {can('prospect:write')
        ? menu(
            Check,
            t('work.base.colQualif'),
            (['qualified', 'disqualified', 'unqualified'] as const).map((q) => ({
              id: q,
              label: t(`crm.qualification.${q}`),
              action: { type: 'qualify', qualification: q },
            })),
            ids,
            clear,
          )
        : null}
    </>
  );
  const dialog = (
    <Dialog open={!!newList} onOpenChange={(o) => !o && setNewList(null)}>
      <DialogContent closeLabel={t('app.common.close')}>
        <DialogHeader>
          <DialogTitle>{t('work.base.newList')}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const name = String(new FormData(e.currentTarget).get('name') ?? '').trim();
            const r = await apiSend<{ id: string }>('/api/lists', 'POST', { name });
            if (r.error) return toast(r.error.message || t('auth.errors.unknown'));
            toast(t('crm.listCreated'));
            if (newList?.length)
              await run(newList, { type: 'add_to_list', listId: r.data.id }, () => undefined);
            setNewList(null);
          }}
        >
          <Field id="nl-name" label={t('crm.newListName')}>
            <Input name="name" required maxLength={80} />
          </Field>
          <DialogFooter>
            <Button type="submit" variant="primary">
              {t('app.common.create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
  return { render, dialog, lists };
}

export function useFacets(rows: ApiProspectRow[]) {
  const t = useT();
  const locale = useLocale();
  const fmt = useFormat();
  const stages = useStages();
  const countries = [...new Set(rows.map((p) => p.countryCode).filter(Boolean) as string[])].sort();
  const owners = [...new Set(rows.map((p) => p.ownerName).filter(Boolean) as string[])].sort();
  const facets: Facet<ApiProspectRow>[] = [
    {
      id: 'cc',
      label: t('work.base.fCountry'),
      options: countries.map((c) => ({ value: c, label: `${c}, ${fmt.country(c)}` })),
      get: (p) => p.countryCode ?? '',
    },
    {
      id: 'stage',
      label: t('work.base.fStage'),
      options: stages.map((s) => ({ value: s.key, label: s.label[locale] })),
      get: (p) => p.stage,
    },
    {
      id: 'email',
      label: t('work.base.fEmail'),
      options: (['valid', 'risky', 'invalid', 'none'] as const).map((s) => ({
        value: s,
        label: t(`app.emailStatus.${s}`),
      })),
      get: (p) => p.emailStatus,
    },
    {
      id: 'owner',
      label: t('work.base.fOwner'),
      options: owners.map((o) => ({ value: o, label: o })),
      get: (p) => p.ownerName ?? '',
    },
  ];
  const stageLabel = (k: string) => stages.find((s) => s.key === k)?.label[locale] ?? k;
  return { facets, stageLabel };
}
