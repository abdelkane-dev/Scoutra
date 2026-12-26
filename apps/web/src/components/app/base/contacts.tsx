'use client';
import * as React from 'react';
import { Avatar, CountryCode, EmptyState, Panel, Status } from '@scoutra/ui';
import type { MessageKey } from '@scoutra/i18n';
import { useFormat, useT } from '@/lib/i18n/client';
import type { ApiProspectRow } from '@/lib/api-types';
import { DataTable, type Column } from '../data-table';
import { ProspectPanel } from '../prospect-panel';
import { Loading, tone, useFacets, useProspects } from './shared';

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
