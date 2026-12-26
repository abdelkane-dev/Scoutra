'use client';
import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Download, Trash2 } from 'lucide-react';
import {
  Avatar,
  Badge,
  Button,
  CountryCode,
  EmptyState,
  Panel,
  Score,
  Status,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  buttonVariants,
  toast,
} from '@scoutra/ui';
import { useFormat, useT } from '@/lib/i18n/client';
import { apiSend } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import type { ApiProspectRow, ApiView } from '@/lib/api-types';
import { DataTable, type Column, type SavedView } from '../data-table';
import { ProspectPanel } from '../prospect-panel';
import { useApp, usePerm } from '../app-provider';
import { Loading, tone, useBulk, useFacets, useProspects } from './shared';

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
