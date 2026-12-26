'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Plus, ShieldCheck, ShieldOff, Download } from 'lucide-react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  Panel,
  SkeletonRows,
  toast,
} from '@scoutra/ui';
import { useFormat, useT } from '@/lib/i18n/client';
import { useApi } from '@/lib/use-api';
import { usePerm } from '../app-provider';
import { DataTable, type Column } from '../data-table';
import { useActionError } from './shared';

/* ---------------- Exports CSV ---------------- */
interface Exp {
  id: string;
  name: string;
  format: string;
  rows: number;
  by: string;
  at: string;
}
export function ExportsView() {
  const t = useT();
  const fmt = useFormat();
  const router = useRouter();
  const { can, needs2fa } = usePerm();
  const onError = useActionError();
  const list = useApi<{ items: Exp[] }>(can('prospect:export') ? '/api/exports' : null);
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const cols: Column<Exp>[] = [
    {
      id: 'name',
      header: t('insight.exports.colName'),
      primary: true,
      cell: (e) => <b className="font-semibold">{e.name}</b>,
    },
    {
      id: 'format',
      header: t('insight.exports.colFormat'),
      cell: (e) => <Badge tone="outline">{e.format.toUpperCase()}</Badge>,
    },
    {
      id: 'rows',
      header: t('insight.exports.colRows'),
      align: 'right',
      sortValue: (e) => e.rows,
      cell: (e) => e.rows,
    },
    {
      id: 'by',
      header: t('insight.exports.colBy'),
      cell: (e) => <span className="text-ink-2">{e.by}</span>,
      mobileHidden: true,
    },
    {
      id: 'when',
      header: t('insight.exports.colWhen'),
      sortValue: (e) => e.at,
      cell: (e) => (
        <span className="text-ink-3">
          {new Date(e.at).toLocaleString(fmt.tag, { dateStyle: 'medium', timeStyle: 'short' })}
        </span>
      ),
    },
  ];
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex items-center gap-2 text-label-13 font-normal text-ink-2">
          <ShieldCheck className="size-4 text-ink-3" strokeWidth={1.75} aria-hidden />
          {t('insight.exports.auditNote')}
        </p>
        <span className="flex-1" />
        <Button
          variant="primary"
          onClick={() =>
            can('prospect:export') ? setOpen(true) : router.push('/two-factor/setup?next=/exports')
          }
        >
          {needs2fa('prospect:export') ? (
            <ShieldOff aria-hidden strokeWidth={1.75} />
          ) : (
            <Plus aria-hidden strokeWidth={1.75} />
          )}
          {needs2fa('prospect:export')
            ? t('app.shell.twoFactorCta')
            : t('insight.exports.newExport')}
        </Button>
      </div>
      {list.loading ? (
        <Panel>
          <SkeletonRows rows={4} />
        </Panel>
      ) : list.data?.items.length ? (
        <DataTable
          rows={list.data.items}
          columns={cols}
          getId={(e) => e.id}
          getLabel={(e) => e.name}
          caption={t('insight.exports.title')}
        />
      ) : (
        <Panel>
          <EmptyState art="list" title={t('crm.empty.exports')}>
            {t('crm.empty.exportsBody')}
          </EmptyState>
        </Panel>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={t('app.common.close')}>
          <DialogHeader>
            <DialogTitle>{t('insight.exports.newTitle')}</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const name = String(f.get('name'));
              const min = Number(f.get('min') || 0);
              const format = f.get('format') === 'xlsx' ? 'xlsx' : 'csv';
              setBusy(true);
              // Le serveur renvoie directement le fichier CSV ou XLSX (jamais de lien externe).
              const res = await fetch('/api/exports', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                  name,
                  includeContacts: f.get('contacts') === 'on',
                  format,
                  ...(min ? { filters: { minScore: min } } : {}),
                }),
              });
              setBusy(false);
              if (!res.ok) {
                const j = (await res.json().catch(() => null)) as {
                  error?: { code?: string; message?: string };
                } | null;
                return onError({ message: j?.error?.code, code: j?.error?.code });
              }
              const blob = await res.blob();
              const a = document.createElement('a');
              a.href = URL.createObjectURL(blob);
              a.download = `${name.replace(/[^\w.-]+/g, '_') || 'export'}.${format}`;
              a.click();
              URL.revokeObjectURL(a.href);
              setOpen(false);
              toast(t('crm.downloaded'));
              list.reload();
            }}
          >
            <Field id="ex-name" label={t('crm.exportName')}>
              <Input name="name" required maxLength={80} />
            </Field>
            <Field id="ex-min" label={t('crm.savedMinScore')}>
              <Input name="min" type="number" min={0} max={100} />
            </Field>
            <fieldset className="grid gap-1.5">
              <legend className="mb-1.5 text-label-13">{t('ui.exports.format')}</legend>
              <div className="flex gap-2">
                {(['csv', 'xlsx'] as const).map((fmtId) => (
                  <label
                    key={fmtId}
                    className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-line-strong px-3 text-label-13 has-[:checked]:border-ink has-[:checked]:bg-canvas"
                  >
                    <input
                      type="radio"
                      name="format"
                      value={fmtId}
                      defaultChecked={fmtId === 'csv'}
                      className="accent-ink"
                    />
                    {t(`ui.exports.${fmtId}`)}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="flex items-center gap-2.5 text-copy-14">
              <input type="checkbox" name="contacts" className="size-4 accent-ink" />
              {t('crm.includeContacts')}
            </label>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {t('app.common.cancel')}
              </Button>
              <Button type="submit" variant="primary" disabled={busy}>
                <Download aria-hidden strokeWidth={1.75} />
                {t('insight.exports.create')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
