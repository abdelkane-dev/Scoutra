'use client';
import * as React from 'react';
import { Plus, Trash2, Eye } from 'lucide-react';
import {
  Badge,
  Button,
  CountryCode,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  Panel,
  Switch,
  toast,
} from '@scoutra/ui';
import { useFormat, useT } from '@/lib/i18n/client';
import { apiSend } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import { DataTable, type Column } from '../data-table';
import { usePerm } from '../app-provider';
import { Loading, type Saved, dt, err } from './shared';

export function SavedSearchesView() {
  const t = useT();
  const fmt = useFormat();
  const { can } = usePerm();
  // Créer, modifier, supprimer exige prospect:write (lecture seule : consulter et marquer comme vue).
  const canWrite = can('prospect:write');
  const saved = useApi<{ items: Saved[] }>('/api/saved-searches');
  const [create, setCreate] = React.useState(false);
  const patch = async (id: string, body: Record<string, unknown>, ok: string) => {
    const r = await apiSend(`/api/saved-searches/${id}`, 'PATCH', body);
    if (r.error) return err(t, r.error);
    toast(ok);
    saved.reload();
  };
  const cols: Column<Saved>[] = [
    {
      id: 'name',
      header: t('work.saved.colName'),
      primary: true,
      sortValue: (s) => s.name,
      cell: (s) => (
        <span className="block min-w-0">
          <b className="block truncate font-semibold">{s.name}</b>
          <span className="block truncate text-label-12 font-normal text-ink-3">
            {[s.filters.q, s.filters.minScore ? `≥ ${s.filters.minScore}` : '']
              .filter(Boolean)
              .join(', ')}
          </span>
        </span>
      ),
    },
    {
      id: 'cc',
      header: t('work.saved.colCountries'),
      cell: (s) => (
        <span className="inline-flex gap-1">
          {(s.filters.countries ?? []).map((c) => (
            <CountryCode key={c} code={c} />
          ))}
        </span>
      ),
      mobileHidden: true,
    },
    {
      id: 'results',
      header: t('work.saved.colResults'),
      align: 'right',
      sortValue: (s) => s.results,
      cell: (s) => s.results,
    },
    {
      id: 'fresh',
      header: t('work.saved.colFresh'),
      align: 'right',
      sortValue: (s) => s.fresh,
      cell: (s) =>
        s.fresh ? (
          <Badge tone="accent">{t('work.saved.fresh', { n: s.fresh })}</Badge>
        ) : (
          <span className="text-ink-3">—</span>
        ),
    },
    {
      id: 'seen',
      header: t('work.saved.colLast'),
      cell: (s) => <span className="text-ink-3">{dt(fmt.tag, s.lastSeenAt)}</span>,
      mobileHidden: true,
    },
    {
      id: 'alert',
      header: t('work.saved.colAlert'),
      cell: (s) => (
        <span onClick={(e) => e.stopPropagation()} className="inline-flex">
          <Switch
            checked={s.alert}
            disabled={!canWrite}
            aria-label={`${t('work.saved.colAlert')} : ${s.name}`}
            onCheckedChange={(v) =>
              void patch(s.id, { alert: v }, v ? t('work.saved.alertOn') : t('work.saved.alertOff'))
            }
          />
        </span>
      ),
    },
    {
      id: 'act',
      header: '',
      cell: (s) => (
        <span className="inline-flex gap-1">
          {s.fresh ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void patch(s.id, { markSeen: true }, t('crm.markSeen'))}
            >
              <Eye aria-hidden strokeWidth={1.75} />
              <span className="max-lg:sr-only">{t('crm.markSeen')}</span>
            </Button>
          ) : null}
          {canWrite ? (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`${t('app.common.delete')} : ${s.name}`}
              onClick={async () => {
                await apiSend(`/api/saved-searches/${s.id}`, 'DELETE');
                saved.reload();
              }}
            >
              <Trash2 aria-hidden strokeWidth={1.75} />
            </Button>
          ) : null}
        </span>
      ),
    },
  ];
  if (saved.loading || saved.error) return <Loading error={saved.error} reload={saved.reload} />;
  return (
    <>
      {canWrite ? (
        <div className="flex justify-end">
          <Button variant="primary" onClick={() => setCreate(true)}>
            <Plus aria-hidden strokeWidth={1.75} />
            {t('crm.newSaved')}
          </Button>
        </div>
      ) : null}
      {saved.data?.items.length ? (
        <DataTable
          rows={saved.data.items}
          columns={cols}
          getId={(s) => s.id}
          getLabel={(s) => s.name}
          searchText={(s) => s.name}
          caption={t('work.saved.title')}
        />
      ) : (
        <Panel>
          <EmptyState art="search" title={t('crm.empty.saved')}>
            {t('crm.empty.savedBody')}
          </EmptyState>
        </Panel>
      )}
      <Dialog open={create} onOpenChange={setCreate}>
        <DialogContent closeLabel={t('app.common.close')}>
          <DialogHeader>
            <DialogTitle>{t('crm.newSaved')}</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const min = Number(f.get('min') || 0);
              const r = await apiSend('/api/saved-searches', 'POST', {
                name: String(f.get('name')),
                alert: true,
                filters: { q: String(f.get('q') || '') || undefined, minScore: min || undefined },
              });
              if (r.error) return err(t, r.error);
              setCreate(false);
              toast(t('crm.saved'));
              saved.reload();
            }}
          >
            <Field id="ss-name" label={t('crm.savedName')}>
              <Input name="name" required maxLength={80} />
            </Field>
            <Field id="ss-q" label={t('crm.savedQuery')}>
              <Input name="q" maxLength={120} />
            </Field>
            <Field id="ss-min" label={t('crm.savedMinScore')}>
              <Input name="min" type="number" min={0} max={100} />
            </Field>
            <DialogFooter>
              <Button type="submit" variant="primary">
                {t('app.common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {can('campaign:write') ? null : null}
    </>
  );
}
