'use client';
import * as React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  Button,
  Input,
  Panel,
  PanelHeader,
  PanelTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from '@scoutra/ui';
import { apiSend } from '@/lib/api';
import { HUB, SOURCE_FIELDS, type ManagedConnection, type Connector } from '@/lib/hub-api';
import { useT } from '@/lib/i18n/client';

type Row = { key: number; external: string; source: string };
const toRows = (m: Record<string, string>): Row[] =>
  Object.entries(m).map(([external, source], key) => ({ key, external, source }));

/** Champ de l'outil ↔ champ Scoutra, avec les valeurs par défaut du connecteur. */
export function Mapping({
  c,
  conn,
  reload,
}: {
  c: Connector;
  conn: ManagedConnection;
  reload: () => void;
}) {
  const t = useT();
  const [rows, setRows] = React.useState<Row[]>(() =>
    toRows((conn.config.mapping as Record<string, string> | undefined) ?? c.defaultMapping ?? {}),
  );
  const [busy, setBusy] = React.useState(false);
  const next = React.useRef(1000);
  const patch = (key: number, v: Partial<Row>) =>
    setRows((r) => r.map((x) => (x.key === key ? { ...x, ...v } : x)));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const mapping = Object.fromEntries(rows.map((r) => [r.external.trim(), r.source]));
    const r = await apiSend(HUB.connection(conn.id), 'PATCH', {
      config: { ...conn.config, mapping },
    });
    setBusy(false);
    if (r.error) return toast(r.error.message || t('v2.na.error', { code: r.error.code }));
    toast(t('hub.rules.saved'));
    reload();
  };

  return (
    <Panel aria-labelledby="h-map">
      <PanelHeader>
        <div className="min-w-0 flex-1">
          <PanelTitle id="h-map">{t('hub.mapping.title')}</PanelTitle>
          <p className="text-label-12 font-normal text-ink-3">{t('hub.mapping.lede')}</p>
        </div>
        <Button size="sm" variant="ghost" onClick={() => setRows(toRows(c.defaultMapping ?? {}))}>
          {t('hub.mapping.reset')}
        </Button>
      </PanelHeader>
      <form onSubmit={save} className="grid gap-2 px-4 py-4">
        <div
          aria-hidden
          className="grid grid-cols-[1fr_1fr_44px] gap-2 text-label-12 font-normal text-ink-3"
        >
          <span>{t('hub.mapping.external', { name: c.name })}</span>
          <span>{t('hub.mapping.source')}</span>
        </div>
        <ul className="grid gap-2">
          {rows.map((row) => (
            <li key={row.key} className="grid grid-cols-[1fr_1fr_44px] items-center gap-2">
              <Input
                className="max-sm:h-11"
                aria-label={t('hub.mapping.external', { name: c.name })}
                required
                maxLength={100}
                value={row.external}
                onChange={(e) => patch(row.key, { external: e.target.value })}
              />
              <Select value={row.source} onValueChange={(source) => patch(row.key, { source })}>
                <SelectTrigger aria-label={t('hub.mapping.source')} className="max-sm:h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SOURCE_FIELDS.map((f) => (
                    <SelectItem key={f} value={f}>
                      {t(`hub.sourceFields.${f}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                variant="ghost"
                className="size-11 p-0"
                aria-label={t('hub.mapping.remove', { name: row.external })}
                onClick={() => setRows((r) => r.filter((x) => x.key !== row.key))}
              >
                <Trash2 aria-hidden strokeWidth={1.75} />
              </Button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            variant="ghost"
            className="max-sm:h-11"
            disabled={rows.length >= 30}
            onClick={() =>
              setRows((r) => [...r, { key: next.current++, external: '', source: 'name' }])
            }
          >
            <Plus aria-hidden strokeWidth={1.75} />
            {t('hub.mapping.add')}
          </Button>
          <Button type="submit" variant="secondary" className="max-sm:h-11" disabled={busy}>
            {t('hub.rules.save')}
          </Button>
        </div>
      </form>
    </Panel>
  );
}
