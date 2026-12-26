'use client';
import * as React from 'react';
import { Check, X } from 'lucide-react';
import { Button, CountryCode, EmptyState, Panel, Score, toast } from '@scoutra/ui';
import { useFormat, useT } from '@/lib/i18n/client';
import { apiSend } from '@/lib/api';
import type { ApiProspectRow } from '@/lib/api-types';
import { DataTable, type Column } from '../data-table';
import { ProspectPanel } from '../prospect-panel';
import { usePerm } from '../app-provider';
import { Loading, useBulk, useFacets, useProspects } from './shared';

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
