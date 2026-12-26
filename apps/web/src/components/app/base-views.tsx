'use client';
import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  KanbanSquare,
  ListPlus,
  Workflow,
  Download,
  UserPlus,
  Check,
  X,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  Avatar,
  Badge,
  Button,
  CountryCode,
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
  Score,
  SkeletonRows,
  Status,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  buttonVariants,
  toast,
} from '@scoutra/ui';
import type { MessageKey } from '@scoutra/i18n';
import { useFormat, useLocale, useT } from '@/lib/i18n/client';
import { apiSend } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import { useLists, useMembers, useSequences, useStages } from '@/lib/use-refs';
import type { ApiProspectRow, ApiView } from '@/lib/api-types';
import { DataTable, type Column, type Facet, type SavedView } from './data-table';
import { ProspectPanel } from './prospect-panel';
import { useApp, usePerm } from './app-provider';

const tone = { valid: 'ok', risky: 'warn', invalid: 'bad', none: 'none' } as const;

function BulkButton({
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
function useProspects(query = '') {
  return useApi<{ items: ApiProspectRow[] }>(
    `/api/prospects?delivered=true&sort=score&limit=100${query}`,
  );
}

function Loading({ error, reload }: { error: boolean; reload: () => void }) {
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
function useBulk(onDone: () => void) {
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

function useFacets(rows: ApiProspectRow[]) {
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

export function ProspectsView() {
  const t = useT();
  const fmt = useFormat();
  const params = useSearchParams();
  const { user } = useApp();
  const { can } = usePerm();
  const prospects = useProspects();
  const views = useApi<{ items: ApiView[] }>('/api/views');
  const [open, setOpen] = React.useState<string | null>(params.get('open'));
  const rows = prospects.data?.items ?? [];
  const { facets, stageLabel } = useFacets(rows);
  const bulk = useBulk(prospects.reload);

  const builtIn: SavedView<ApiProspectRow>[] = [
    { id: 'all', label: t('work.base.viewAll'), filter: () => true },
    { id: 'mine', label: t('work.base.viewMine'), filter: (p) => p.ownerUserId === user.id },
    { id: 'hot', label: t('work.base.viewHot'), filter: (p) => (p.score ?? 0) >= 80 },
    { id: 'noemail', label: t('work.base.viewNoEmail'), filter: (p) => p.emailStatus !== 'valid' },
  ];
  const saved: SavedView<ApiProspectRow>[] = (views.data?.items ?? []).map((v) => {
    const f = v.filters as { minScore?: number; country?: string; stage?: string; q?: string };
    return {
      id: v.id,
      label: v.name,
      filter: (p) =>
        (!f.minScore || (p.score ?? 0) >= f.minScore) &&
        (!f.country || p.countryCode === f.country) &&
        (!f.stage || p.stage === f.stage) &&
        (!f.q || p.displayName.toLowerCase().includes(String(f.q).toLowerCase())),
    };
  });

  const cols: Column<ApiProspectRow>[] = [
    {
      id: 'name',
      header: t('work.base.colProspect'),
      primary: true,
      sortValue: (p) => p.displayName,
      cell: (p) => (
        <span className="block min-w-0">
          <b className="block truncate font-semibold">{p.displayName}</b>
          <span className="block truncate text-label-12 font-normal text-ink-3">
            {[p.city, p.websiteDomain].filter(Boolean).join(', ')}
          </span>
        </span>
      ),
    },
    {
      id: 'cc',
      header: t('work.base.colCountry'),
      sortValue: (p) => p.countryCode ?? '',
      cell: (p) =>
        p.countryCode ? (
          <CountryCode code={p.countryCode} title={fmt.country(p.countryCode)} />
        ) : (
          '—'
        ),
      mobileHidden: true,
    },
    {
      id: 'email',
      header: t('work.base.colEmail'),
      sortValue: (p) => p.emailStatus,
      cell: (p) => (
        <Status tone={tone[p.emailStatus]}>{t(`app.emailStatus.${p.emailStatus}`)}</Status>
      ),
      mobileHidden: true,
    },
    {
      id: 'stage',
      header: t('work.base.colStage'),
      sortValue: (p) => p.stage,
      cell: (p) => (
        <Badge tone={p.stage === 'won' ? 'accent' : 'neutral'}>{stageLabel(p.stage)}</Badge>
      ),
      mobileHidden: true,
    },
    {
      id: 'qualif',
      header: t('work.base.colQualif'),
      cell: (p) => <span className="text-ink-2">{t(`crm.qualification.${p.qualification}`)}</span>,
      hidden: true,
      mobileHidden: true,
    },
    {
      id: 'owner',
      header: t('work.base.colOwner'),
      sortValue: (p) => p.ownerName ?? '',
      cell: (p) =>
        p.ownerName ? (
          <span className="inline-flex items-center gap-2 text-ink-2">
            <Avatar name={p.ownerName} size="sm" />
            {p.ownerName.split(' ')[0]}
          </span>
        ) : (
          <span className="text-ink-3">—</span>
        ),
      mobileHidden: true,
    },
    {
      id: 'source',
      header: t('work.base.colSource'),
      cell: (p) => <span className="text-ink-2">{p.sourceCodes.join(', ')}</span>,
      hidden: true,
      mobileHidden: true,
    },
    {
      id: 'value',
      header: t('work.base.colValue'),
      align: 'right',
      sortValue: (p) => p.valueAmount ?? 0,
      cell: (p) => (p.valueAmount ? fmt.money(p.valueAmount) : '—'),
      mobileHidden: true,
    },
    {
      id: 'added',
      header: t('work.base.colAdded'),
      align: 'right',
      sortValue: (p) => p.deliveredAt ?? '',
      cell: (p) => (
        <span className="text-ink-3">
          {p.deliveredAt
            ? new Date(p.deliveredAt).toLocaleDateString(fmt.tag, {
                day: 'numeric',
                month: 'short',
              })
            : '—'}
        </span>
      ),
      mobileHidden: true,
    },
    {
      id: 'score',
      header: t('work.base.colScore'),
      sortValue: (p) => p.score ?? 0,
      cell: (p) => (p.score !== null ? <Score value={p.score} /> : '—'),
    },
  ];

  if (prospects.loading || prospects.error)
    return <Loading error={!!prospects.error} reload={prospects.reload} />;
  return (
    <Tabs defaultValue="all" className="grid min-w-0 gap-4 [&>*]:min-w-0">
      <TabsList>
        <TabsTrigger value="all">
          {t('work.base.tabPeople')}{' '}
          <span className="text-label-12 text-ink-3 tnum">{rows.length}</span>
        </TabsTrigger>
        <TabsTrigger value="lists">
          {t('work.base.tabLists')}{' '}
          <span className="text-label-12 text-ink-3 tnum">
            {bulk.lists.data?.items.length ?? ''}
          </span>
        </TabsTrigger>
      </TabsList>
      <TabsContent value="all">
        {rows.length === 0 ? (
          <Panel>
            <EmptyState
              art="search"
              title={t('crm.empty.prospects')}
              action={
                can('campaign:write') ? (
                  <Link href="/search" className={buttonVariants({ variant: 'primary' })}>
                    {t('home.newSearch')}
                  </Link>
                ) : null
              }
            >
              {t('crm.empty.prospectsBody')}
            </EmptyState>
          </Panel>
        ) : (
          <DataTable
            rows={rows}
            columns={cols}
            getId={(p) => p.id}
            getLabel={(p) => p.displayName}
            facets={facets}
            views={[...builtIn, ...saved]}
            searchText={(p) => `${p.displayName} ${p.city ?? ''} ${p.websiteDomain ?? ''}`}
            onRowClick={(p) => setOpen(p.id)}
            activeId={open}
            bulkActions={can('prospect:write') ? bulk.render : undefined}
            caption={t('work.base.prospectsTitle')}
            onSaveView={
              !can('prospect:write')
                ? undefined
                : async ({ q, filters }) => {
                    const name = window.prompt(t('crm.viewName'));
                    if (!name) return;
                    const r = await apiSend('/api/views', 'POST', {
                      name,
                      shared: false,
                      filters: {
                        q: q || undefined,
                        country: filters.cc?.[0],
                        stage: filters.stage?.[0],
                      },
                    });
                    if (r.error) return toast(r.error.message || t('auth.errors.unknown'));
                    toast(t('crm.viewSaved'));
                    views.reload();
                  }
            }
          />
        )}
      </TabsContent>
      <TabsContent value="lists">
        {!bulk.lists.data?.items.length ? (
          <Panel>
            <EmptyState art="list" title={t('crm.empty.lists')} />
          </Panel>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
            {bulk.lists.data.items.map((l) => (
              <li key={l.id} className="flex items-center gap-4 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-label-14 font-semibold">{l.name}</p>
                  <p className="text-label-12 font-normal text-ink-3">
                    {t('work.base.listCount', { n: l.size })}
                  </p>
                </div>
                <Tooltip content={t('app.common.delete')}>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`${t('app.common.delete')} : ${l.name}`}
                    onClick={async () => {
                      await apiSend(`/api/lists/${l.id}`, 'DELETE');
                      bulk.lists.reload();
                    }}
                  >
                    <Trash2 aria-hidden strokeWidth={1.75} />
                  </Button>
                </Tooltip>
              </li>
            ))}
          </ul>
        )}
      </TabsContent>
      {bulk.dialog}
      <ProspectPanel id={open} onClose={() => setOpen(null)} onChanged={prospects.reload} />
      <Link href="/exports" className="sr-only">
        {t('work.base.bulkExport')}
        <Download aria-hidden />
      </Link>
    </Tabs>
  );
}

export function LeadsView() {
  const t = useT();
  const fmt = useFormat();
  const { can } = usePerm();
  const prospects = useProspects('&qualification=unqualified');
  const [open, setOpen] = React.useState<string | null>(null);
  const rows = prospects.data?.items ?? [];
  const { facets } = useFacets(rows);
  const bulk = useBulk(prospects.reload);
  const qualify = async (id: string, qualification: string) => {
    const r = await apiSend(`/api/prospects/${id}`, 'PATCH', { qualification });
    if (r.error) return toast(r.error.message || t('auth.errors.unknown'));
    toast(t(`crm.qualification.${qualification as 'qualified'}`));
    prospects.reload();
  };
  const cols: Column<ApiProspectRow>[] = [
    {
      id: 'name',
      header: t('work.base.colProspect'),
      primary: true,
      sortValue: (p) => p.displayName,
      cell: (p) => <b className="block truncate font-semibold">{p.displayName}</b>,
    },
    {
      id: 'source',
      header: t('work.base.colSource'),
      cell: (p) => <span className="text-ink-2">{p.sourceCodes.join(', ')}</span>,
      mobileHidden: true,
    },
    {
      id: 'cc',
      header: t('work.base.colCountry'),
      cell: (p) =>
        p.countryCode ? (
          <CountryCode code={p.countryCode} title={fmt.country(p.countryCode)} />
        ) : (
          '—'
        ),
      mobileHidden: true,
    },
    {
      id: 'sla',
      header: t('work.base.colSla'),
      align: 'right',
      sortValue: (p) => p.deliveredAt ?? '',
      cell: (p) => {
        const h = p.deliveredAt
          ? Math.round((Date.now() - new Date(p.deliveredAt).getTime()) / 3.6e6)
          : 0;
        return (
          <span className={h > 24 ? 'text-bad' : 'text-ink-2'}>
            {t('work.base.slaHours', { n: h })}
          </span>
        );
      },
      mobileHidden: true,
    },
    {
      id: 'owner',
      header: t('work.base.colOwner'),
      cell: (p) => <span className="text-ink-2">{p.ownerName ?? '—'}</span>,
      mobileHidden: true,
    },
    {
      id: 'act',
      header: t('work.base.colQualif'),
      cell: (p) =>
        can('prospect:write') ? (
          <span className="inline-flex gap-1" onClick={(e) => e.stopPropagation()}>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void qualify(p.id, 'qualified')}
              aria-label={`${t('work.base.qualify')} : ${p.displayName}`}
            >
              <Check aria-hidden strokeWidth={1.75} />
              <span className="max-lg:sr-only">{t('work.base.qualify')}</span>
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void qualify(p.id, 'disqualified')}
              aria-label={`${t('work.base.disqualify')} : ${p.displayName}`}
            >
              <X aria-hidden strokeWidth={1.75} />
            </Button>
          </span>
        ) : (
          <span className="text-ink-3">{t('crm.qualification.unqualified')}</span>
        ),
    },
    {
      id: 'score',
      header: t('work.base.colScore'),
      sortValue: (p) => p.score ?? 0,
      cell: (p) => (p.score !== null ? <Score value={p.score} /> : '—'),
    },
  ];
  if (prospects.loading || prospects.error)
    return <Loading error={!!prospects.error} reload={prospects.reload} />;
  if (!rows.length)
    return (
      <Panel>
        <EmptyState art="list" title={t('crm.empty.leads')}>
          {t('crm.empty.leadsBody')}
        </EmptyState>
      </Panel>
    );
  return (
    <>
      <DataTable
        rows={rows}
        columns={cols}
        getId={(p) => p.id}
        getLabel={(p) => p.displayName}
        facets={[facets[0]!, facets[3]!]}
        searchText={(p) => p.displayName}
        onRowClick={(p) => setOpen(p.id)}
        activeId={open}
        bulkActions={can('prospect:write') ? bulk.render : undefined}
        caption={t('work.base.leadsTitle')}
      />
      {bulk.dialog}
      <ProspectPanel id={open} onClose={() => setOpen(null)} onChanged={prospects.reload} />
    </>
  );
}

export function ContactsView() {
  const t = useT();
  const fmt = useFormat();
  const prospects = useProspects();
  const [open, setOpen] = React.useState<string | null>(null);
  const rows = prospects.data?.items ?? [];
  const { facets } = useFacets(rows);
  const cols: Column<ApiProspectRow>[] = [
    {
      id: 'name',
      header: t('work.base.colProspect'),
      primary: true,
      sortValue: (p) => p.displayName,
      cell: (p) => (
        <span className="flex min-w-0 items-center gap-2.5">
          <Avatar name={p.displayName} />
          <b className="truncate font-semibold">{p.displayName}</b>
        </span>
      ),
    },
    {
      id: 'cc',
      header: t('work.base.colCountry'),
      cell: (p) =>
        p.countryCode ? (
          <CountryCode code={p.countryCode} title={fmt.country(p.countryCode)} />
        ) : (
          '—'
        ),
      mobileHidden: true,
    },
    {
      id: 'email',
      header: t('work.base.colEmail'),
      cell: (p) => (
        <Status tone={tone[p.emailStatus]}>{t(`app.emailStatus.${p.emailStatus}`)}</Status>
      ),
      mobileHidden: true,
    },
    {
      id: 'channels',
      header: t('work.base.colChannels'),
      cell: (p) => (
        <span className="text-ink-2">
          {p.channels.map((c) => t(`app.channels.${c.channel}` as MessageKey)).join(', ') || '—'}
        </span>
      ),
    },
    {
      id: 'site',
      header: t('app.prospect.website'),
      cell: (p) => <span className="text-ink-2">{p.websiteDomain ?? '—'}</span>,
      mobileHidden: true,
    },
  ];
  if (prospects.loading || prospects.error)
    return <Loading error={!!prospects.error} reload={prospects.reload} />;
  if (!rows.length)
    return (
      <Panel>
        <EmptyState art="team" title={t('crm.empty.contacts')}>
          {t('crm.empty.contactsBody')}
        </EmptyState>
      </Panel>
    );
  return (
    <>
      <DataTable
        rows={rows}
        columns={cols}
        getId={(p) => p.id}
        getLabel={(p) => p.displayName}
        facets={[facets[0]!, facets[2]!]}
        searchText={(p) => `${p.displayName} ${p.websiteDomain ?? ''}`}
        onRowClick={(p) => setOpen(p.id)}
        activeId={open}
        caption={t('work.base.contactsTitle')}
      />
      <ProspectPanel id={open} onClose={() => setOpen(null)} onChanged={prospects.reload} />
    </>
  );
}
