'use client';
import * as React from 'react';
import {
  Download,
  KeyRound,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Webhook as WebhookIcon,
} from 'lucide-react';
import {
  Badge,
  Button,
  Checkbox,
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
  PanelHeader,
  PanelTitle,
  Segmented,
  SkeletonRows,
  Status,
  Switch,
  Tabs,
  buttonVariants,
  TabsContent,
  TabsList,
  TabsTrigger,
  cn,
  toast,
} from '@scoutra/ui';
import type { MessageKey } from '@scoutra/i18n';
import { apiFetch, apiSend } from '@/lib/api';
import { useFormat, useT } from '@/lib/i18n/client';
import { safeHref } from '@/lib/safe-url';
import {
  V2,
  isUnavailable,
  msgId,
  useV2,
  type Delivery,
  type PublicKey,
  type Usage,
  type Webhook,
} from '@/lib/v2-api';
import { usePerm } from '../app-provider';
import { Code, Confirm, CopyButton, Gate, NotYet } from './shared';

const TABS = ['keys', 'usage', 'docs', 'webhooks', 'mcp', 'n8n'] as const;
type Tab = (typeof TABS)[number];
const SCOPES = [
  'index:read',
  'prospects:read',
  'prospects:write',
  'missions:read',
  'missions:write',
  'lists:write',
  'suppressions:write',
  'webhooks:manage',
  'usage:read',
  'credits:spend',
] as const;
const EVENTS = [
  'prospect.delivered',
  'signal.detected',
  'mission.run_completed',
  'campaign.completed',
  'message.drafted',
  'message.replied',
  'prospect.stage_changed',
  'credits.low',
  'suppression.added',
] as const;

const origin = () =>
  typeof window === 'undefined' ? 'https://app.scoutra.ai' : window.location.origin;

export function DevelopersView() {
  const t = useT();
  const { can, needs2fa } = usePerm();
  const [tab, setTab] = React.useState<Tab>('keys');
  React.useEffect(() => {
    const h = window.location.hash.slice(1) as Tab;
    if (TABS.includes(h)) setTab(h);
  }, []);
  const locked = !can('apikey:manage') && needs2fa('apikey:manage');
  const hooksLocked = !can('integration:manage');
  return (
    <Tabs
      value={tab}
      onValueChange={(v) => {
        setTab(v as Tab);
        window.history.replaceState(null, '', `#${v}`);
      }}
      className="grid gap-4"
    >
      <TabsList aria-label={t('v2.dev.title')}>
        {TABS.map((k) => (
          <TabsTrigger key={k} value={k}>
            {t(`v2.dev.tabs.${k}`)}
          </TabsTrigger>
        ))}
      </TabsList>
      {locked ? (
        <p className="flex items-start gap-2.5 rounded-md border border-warn/40 bg-warn-soft px-3.5 py-2.5 text-copy-14">
          <ShieldAlert
            className="mt-0.5 size-4 shrink-0 text-warn"
            strokeWidth={1.75}
            aria-hidden
          />
          {t('v2.dev.twoFactor')}
        </p>
      ) : null}
      <TabsContent value="keys">
        <KeysTab disabled={locked} />
      </TabsContent>
      <TabsContent value="usage">
        <UsageTab />
      </TabsContent>
      <TabsContent value="docs">
        <DocsTab />
      </TabsContent>
      <TabsContent value="webhooks">
        <WebhooksTab disabled={hooksLocked} />
      </TabsContent>
      <TabsContent value="mcp">
        <McpTab />
      </TabsContent>
      <TabsContent value="n8n">
        <N8nTab />
      </TabsContent>
    </Tabs>
  );
}

/* --------------------------------- Clés d'API --------------------------------- */
function keyState(k: PublicKey): 'active' | 'revoked' | 'expired' {
  if (k.revokedAt) return 'revoked';
  if (k.expiresAt && new Date(k.expiresAt).getTime() < Date.now()) return 'expired';
  return 'active';
}

/** Affichage unique d'un secret : il vit dans l'état du dialogue et disparaît à la fermeture. */
function SecretOnce({
  secret,
  title,
  body,
  onClose,
}: {
  secret: string | null;
  title: string;
  body: string;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Dialog open={!!secret} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{body}</DialogDescription>
        </DialogHeader>
        {secret ? (
          <div className="grid gap-2">
            <Code>{secret}</Code>
            <CopyButton
              value={secret}
              label={t('v2.dev.keys.copy')}
              done={t('v2.dev.keys.copied')}
              className="justify-self-start"
            />
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="ink" onClick={onClose}>
            {t('v2.dev.keys.done')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function KeysTab({ disabled }: { disabled: boolean }) {
  const t = useT();
  const fmt = useFormat();
  const keys = useV2<{ items: PublicKey[] }>(V2.keys);
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState('');
  const [scopes, setScopes] = React.useState<string[]>(['index:read', 'prospects:read']);
  const [days, setDays] = React.useState<'30' | '90' | '365' | 'never'>('90');
  const [secret, setSecret] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [revoke, setRevoke] = React.useState<PublicKey | null>(null);
  const [rotate, setRotate] = React.useState<PublicKey | null>(null);
  const date = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString(fmt.tag) : '—');

  const create = async () => {
    setBusy(true);
    const r = await apiSend<{ key: PublicKey; secret: string }>(V2.keys, 'POST', {
      name: name.trim(),
      scopes,
      expiresInDays: days === 'never' ? null : Number(days),
    });
    setBusy(false);
    if (r.error) return toast(r.error.message || t('v2.na.error', { code: r.error.code }));
    setOpen(false);
    setName('');
    setSecret(r.data.secret);
    toast(t('v2.dev.keys.created'));
    keys.reload();
  };
  const doRotate = async (k: PublicKey) => {
    setRotate(null);
    const r = await apiSend<{ secret: string }>(V2.keyRotate(k.id), 'POST', {});
    if (r.error) return toast(r.error.message || t('v2.na.error', { code: r.error.code }));
    setSecret(r.data.secret);
    toast(t('v2.dev.keys.rotated'));
    keys.reload();
  };
  const doRevoke = async (k: PublicKey) => {
    setRevoke(null);
    const r = await apiSend(V2.key(k.id), 'DELETE');
    if (r.error) return toast(r.error.message || t('v2.na.error', { code: r.error.code }));
    toast(t('v2.dev.keys.revoked'));
    keys.reload();
  };

  return (
    <Panel aria-labelledby="h-keys">
      <PanelHeader>
        <div className="min-w-0 flex-1">
          <PanelTitle id="h-keys">{t('v2.dev.keys.title')}</PanelTitle>
          <p className="text-label-12 font-normal text-ink-3">{t('v2.dev.keys.lede')}</p>
        </div>
        {!keys.unavailable ? (
          <Button variant="primary" onClick={() => setOpen(true)} disabled={disabled}>
            <Plus className="size-4" strokeWidth={1.75} aria-hidden />
            {t('v2.dev.keys.new')}
          </Button>
        ) : null}
      </PanelHeader>
      <Gate
        bare
        loading={keys.loading}
        error={keys.error}
        unavailable={keys.unavailable}
        reload={keys.reload}
        art="plug"
      >
        {(keys.data?.items ?? []).length === 0 ? (
          <EmptyState art="plug" title={t('v2.dev.keys.empty')}>
            {t('v2.dev.keys.emptyBody')}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-copy-14">
              <thead className="text-label-12 text-ink-3">
                <tr className="border-b border-line">
                  <th className="px-4 py-2 font-normal">{t('v2.dev.keys.name')}</th>
                  <th className="px-4 py-2 font-normal">{t('v2.dev.keys.prefix')}</th>
                  <th className="px-4 py-2 font-normal">{t('v2.dev.keys.scopes')}</th>
                  <th className="px-4 py-2 font-normal">{t('v2.dev.keys.lastUsed')}</th>
                  <th className="px-4 py-2 font-normal">{t('v2.dev.keys.expiresAt')}</th>
                  <th className="px-4 py-2 font-normal">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {keys.data!.items.map((k) => {
                  const st = keyState(k);
                  return (
                    <tr key={k.id} className="border-b border-line last:border-0 align-top">
                      <td className="min-w-[220px] px-4 py-3">
                        <span className="block font-medium">{k.name}</span>
                        <Status tone={st === 'active' ? 'ok' : 'none'} className="text-label-12">
                          {t(`v2.dev.keys.state.${st}`)}
                        </Status>
                        {k.ratePerMinute ? (
                          <span className="block text-label-12 font-normal text-ink-3 tnum">
                            {t('v2.dev.keys.rate')} :{' '}
                            {t('v2.dev.usage.perMin', { n: fmt.n(k.ratePerMinute) })}
                          </span>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-[12.5px] text-ink-2">
                        {k.prefix}…
                      </td>
                      <td className="px-4 py-3">
                        <span className="flex max-w-[280px] flex-wrap gap-1">
                          {k.scopes.map((s) => (
                            <Badge
                              key={s}
                              tone="outline"
                              title={t(`v2.dev.keys.scopeNames.${msgId(s)}` as MessageKey)}
                            >
                              {s}
                            </Badge>
                          ))}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-ink-2">
                        {k.lastUsedAt ? date(k.lastUsedAt) : t('v2.dev.keys.neverUsed')}
                      </td>
                      <td className="px-4 py-3 text-ink-2">
                        {k.expiresAt ? date(k.expiresAt) : t('v2.dev.keys.never')}
                      </td>
                      <td className="px-4 py-3">
                        {st === 'active' ? (
                          <span className="flex justify-end gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setRotate(k)}
                              disabled={disabled}
                            >
                              <RefreshCw className="size-3.5" strokeWidth={1.75} aria-hidden />
                              {t('v2.dev.keys.rotate')}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setRevoke(k)}
                              disabled={disabled}
                            >
                              {t('v2.dev.keys.revoke')}
                            </Button>
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Gate>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('v2.dev.keys.new')}</DialogTitle>
            <DialogDescription>{t('v2.dev.keys.lede')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field id="k-name" label={t('v2.dev.keys.name')}>
              <Input
                maxLength={60}
                placeholder={t('v2.dev.keys.namePlaceholder')}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <fieldset className="grid gap-1.5">
              <legend className="mb-1 text-label-13">{t('v2.dev.keys.scopes')}</legend>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {SCOPES.map((s) => (
                  <label key={s} className="flex items-start gap-2 text-copy-14">
                    <Checkbox
                      className="mt-0.5"
                      checked={scopes.includes(s)}
                      onCheckedChange={(v) =>
                        setScopes((x) => (v === true ? [...x, s] : x.filter((y) => y !== s)))
                      }
                    />
                    <span>
                      {t(`v2.dev.keys.scopeNames.${msgId(s)}` as MessageKey)}
                      <span className="block font-mono text-[11.5px] text-ink-3">{s}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="grid gap-1.5">
              <p className="text-label-13">{t('v2.dev.keys.expires')}</p>
              <Segmented
                label={t('v2.dev.keys.expires')}
                value={days}
                onChange={setDays}
                options={[
                  { value: '30', label: t('v2.dev.keys.days', { n: 30 }) },
                  { value: '90', label: t('v2.dev.keys.days', { n: 90 }) },
                  { value: '365', label: t('v2.dev.keys.days', { n: 365 }) },
                  { value: 'never', label: t('v2.dev.keys.never') },
                ]}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {t('v2.today.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void create()}
              disabled={busy || !name.trim() || scopes.length === 0}
            >
              <KeyRound className="size-4" strokeWidth={1.75} aria-hidden />
              {t('v2.dev.keys.create')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <SecretOnce
        secret={secret}
        title={t('v2.dev.keys.created')}
        body={t('v2.dev.keys.shownOnce')}
        onClose={() => setSecret(null)}
      />
      <Confirm
        open={!!revoke}
        onOpenChange={(o) => !o && setRevoke(null)}
        title={t('v2.dev.keys.revoke')}
        body={t('v2.dev.keys.revokeConfirm', { name: revoke?.name ?? '' })}
        confirm={t('v2.dev.keys.revoke')}
        cancel={t('v2.today.cancel')}
        danger
        onConfirm={() => revoke && void doRevoke(revoke)}
      />
      <Confirm
        open={!!rotate}
        onOpenChange={(o) => !o && setRotate(null)}
        title={t('v2.dev.keys.rotate')}
        body={t('v2.dev.keys.rotateConfirm')}
        confirm={t('v2.dev.keys.rotate')}
        cancel={t('v2.today.cancel')}
        onConfirm={() => rotate && void doRotate(rotate)}
      />
    </Panel>
  );
}

/* ----------------------------------- Usage ----------------------------------- */
function UsageTab() {
  const t = useT();
  const fmt = useFormat();
  const u = useV2<Usage>(V2.usage);
  const max = Math.max(1, ...(u.data?.byEndpoint ?? []).map((e) => e.calls));
  return (
    <Gate
      loading={u.loading}
      error={u.error}
      unavailable={u.unavailable}
      reload={u.reload}
      art="chart"
    >
      {u.data ? (
        <div className="grid gap-4">
          <dl
            className="grid overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4 [&>div]:bg-surface"
            style={{ gap: 1 }}
          >
            {(
              [
                [
                  t('v2.dev.usage.rate'),
                  u.data.ratePerMinute
                    ? t('v2.dev.usage.perMin', { n: fmt.n(u.data.ratePerMinute) })
                    : '—',
                ],
                [t('v2.dev.usage.requests'), fmt.n(u.data.month?.requests ?? 0)],
                [t('v2.dev.usage.credits'), fmt.n(u.data.month?.credits ?? 0)],
                [t('v2.dev.usage.errors'), fmt.n(u.data.month?.errors ?? 0)],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="grid gap-1 p-4">
                <dt className="text-label-13 text-ink-3">{k}</dt>
                <dd className="t-figure text-[26px] leading-8">{v}</dd>
              </div>
            ))}
          </dl>
          <Panel aria-labelledby="h-usage-ep">
            <PanelHeader>
              <PanelTitle id="h-usage-ep">{t('v2.dev.usage.byEndpoint')}</PanelTitle>
              <span className="ml-auto text-label-12 font-normal text-ink-3">
                {t('v2.dev.usage.month')}
              </span>
            </PanelHeader>
            {(u.data.byEndpoint ?? []).length === 0 ? (
              <p className="px-4 py-4 text-copy-14 text-ink-3">{t('v2.dev.usage.empty')}</p>
            ) : (
              <table className="w-full text-left text-copy-14">
                <caption className="sr-only">{t('v2.dev.usage.byEndpoint')}</caption>
                <thead className="text-label-12 text-ink-3">
                  <tr className="border-b border-line">
                    <th className="px-4 py-2 font-normal">{t('v2.dev.usage.endpoint')}</th>
                    <th className="w-[40%] px-4 py-2 font-normal">
                      <span className="sr-only">%</span>
                    </th>
                    <th className="px-4 py-2 text-right font-normal">{t('v2.dev.usage.calls')}</th>
                  </tr>
                </thead>
                <tbody>
                  {u.data.byEndpoint!.map((e) => (
                    <tr key={e.endpoint} className="border-b border-line last:border-0">
                      <td className="px-4 py-2.5 font-mono text-[12.5px]">{e.endpoint}</td>
                      <td className="px-4 py-2.5">
                        <span className="block h-1.5 rounded-full bg-sunken" aria-hidden>
                          <span
                            className="block h-full rounded-full bg-accent"
                            style={{ width: `${(e.calls / max) * 100}%` }}
                          />
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold tnum">
                        {fmt.n(e.calls)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="border-t border-line px-4 py-3 text-label-12 font-normal text-ink-3">
              {t('v2.dev.usage.headers')}
            </p>
          </Panel>
        </div>
      ) : null}
    </Gate>
  );
}

/* ------------------------------- Documentation ------------------------------- */
interface OpenApiOp {
  summary?: string;
  description?: string;
  tags?: string[];
  parameters?: {
    name: string;
    in: string;
    required?: boolean;
    description?: string;
    schema?: { type?: string };
  }[];
  requestBody?: { content?: Record<string, { schema?: unknown; example?: unknown }> };
  responses?: Record<string, { description?: string }>;
}
interface OpenApi {
  info?: { title?: string; version?: string };
  servers?: { url: string }[];
  paths?: Record<string, Record<string, OpenApiOp>>;
}
const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

/** Exemple de corps minimal tiré du schéma (propriétés obligatoires, valeurs typées). */
function sampleFrom(schema: unknown, depth = 0): unknown {
  const s = (schema ?? {}) as {
    type?: string;
    properties?: Record<string, unknown>;
    required?: string[];
    items?: unknown;
    example?: unknown;
    enum?: unknown[];
  };
  if (s.example !== undefined) return s.example;
  if (s.enum?.length) return s.enum[0];
  if (depth > 3) return null;
  if (s.type === 'object' || s.properties) {
    const out: Record<string, unknown> = {};
    const keys = s.required?.length ? s.required : Object.keys(s.properties ?? {}).slice(0, 4);
    for (const k of keys) out[k] = sampleFrom(s.properties?.[k], depth + 1);
    return out;
  }
  if (s.type === 'array') return [sampleFrom(s.items, depth + 1)];
  if (s.type === 'integer' || s.type === 'number') return 10;
  if (s.type === 'boolean') return true;
  return 'string';
}

function examples(method: string, url: string, body: unknown) {
  const json = body === undefined ? null : JSON.stringify(body, null, 2);
  const M = method.toUpperCase();
  const curl = [
    `curl -X ${M} '${url}'`,
    `  -H 'Authorization: Bearer $SCOUTRA_API_KEY'`,
    ...(json
      ? [`  -H 'Content-Type: application/json'`, `  -d '${json.replace(/'/g, "'\\''")}'`]
      : []),
  ].join(' \\\n');
  const js = `const res = await fetch('${url}', {
  method: '${M}',
  headers: {
    Authorization: \`Bearer \${process.env.SCOUTRA_API_KEY}\`,${json ? "\n    'Content-Type': 'application/json'," : ''}
  },${json ? `\n  body: JSON.stringify(${json.replace(/\n/g, '\n  ')}),` : ''}
});
const data = await res.json();`;
  const py = `import os, requests

res = requests.${method.toLowerCase()}(
    "${url}",
    headers={"Authorization": f"Bearer {os.environ['SCOUTRA_API_KEY']}"},${json ? `\n    json=${json.replace(/true/g, 'True').replace(/false/g, 'False').replace(/null/g, 'None').replace(/\n/g, '\n    ')},` : ''}
)
data = res.json()`;
  return { curl, js, py };
}

function DocsTab() {
  const t = useT();
  const [spec, setSpec] = React.useState<OpenApi | null>(null);
  const [state, setState] = React.useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [q, setQ] = React.useState('');
  const [sel, setSel] = React.useState<string | null>(null);
  const [lang, setLang] = React.useState<'curl' | 'js' | 'py'>('curl');
  React.useEffect(() => {
    const ctrl = new AbortController();
    void apiFetch<OpenApi>(V2.openapi, { signal: ctrl.signal }).then((r) => {
      if (ctrl.signal.aborted) return;
      if (r.error || !r.data?.paths) return setState('unavailable');
      setSpec(r.data);
      setState('ready');
    });
    return () => ctrl.abort();
  }, []);

  const ops = React.useMemo(() => {
    const out: { id: string; method: string; path: string; op: OpenApiOp }[] = [];
    for (const [path, item] of Object.entries(spec?.paths ?? {}))
      for (const m of METHODS)
        if (item[m]) out.push({ id: `${m} ${path}`, method: m, path, op: item[m]! });
    return out;
  }, [spec]);
  const filtered = ops.filter(
    (o) =>
      !q || `${o.method} ${o.path} ${o.op.summary ?? ''}`.toLowerCase().includes(q.toLowerCase()),
  );
  const current = ops.find((o) => o.id === sel) ?? filtered[0] ?? null;
  const serverUrl =
    safeHref(spec?.servers?.[0]?.url ? new URL(spec.servers[0].url, origin()).toString() : null) ??
    `${origin()}/api/public/v1`;
  const base = serverUrl.replace(/\/$/, '');

  if (state === 'loading')
    return (
      <Panel>
        <SkeletonRows rows={6} />
      </Panel>
    );
  if (state === 'unavailable')
    return (
      <Panel>
        <EmptyState art="list" title={t('v2.dev.docs.title')}>
          {t('v2.dev.docs.unavailable')}
        </EmptyState>
      </Panel>
    );

  const bodySchema = current?.op.requestBody?.content?.['application/json'];
  const body = bodySchema ? (bodySchema.example ?? sampleFrom(bodySchema.schema)) : undefined;
  const ex = current ? examples(current.method, `${base}${current.path}`, body) : null;
  const specHref = `${origin()}${V2.openapi}`;

  return (
    <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)] lg:items-start">
      <Panel className="lg:sticky lg:top-4">
        <div className="grid gap-2 border-b border-line p-3">
          <Input
            aria-label={t('v2.dev.docs.filter')}
            placeholder={t('v2.dev.docs.filter')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        {filtered.length === 0 ? (
          <p className="px-4 py-4 text-copy-14 text-ink-3">{t('v2.dev.docs.empty')}</p>
        ) : (
          <ul className="max-h-[60vh] overflow-y-auto py-1">
            {filtered.map((o) => (
              <li key={o.id}>
                <button
                  type="button"
                  onClick={() => setSel(o.id)}
                  aria-current={current?.id === o.id ? 'true' : undefined}
                  className={cn(
                    'grid w-full grid-cols-[52px_minmax(0,1fr)] items-baseline gap-2 px-3 py-2 text-left hover:bg-hover',
                    current?.id === o.id && 'bg-sunken',
                  )}
                >
                  <span
                    className={cn(
                      'font-mono text-[11px] font-semibold uppercase',
                      o.method === 'get'
                        ? 'text-info'
                        : o.method === 'delete'
                          ? 'text-bad'
                          : 'text-accent-text',
                    )}
                  >
                    {o.method}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-mono text-[12px]">{o.path}</span>
                    {o.op.summary ? (
                      <span className="block truncate text-label-12 font-normal text-ink-3">
                        {o.op.summary}
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {current && ex ? (
        <Panel>
          <div className="grid gap-5 p-4 sm:p-6">
            <div className="grid gap-1">
              <p className="flex flex-wrap items-center gap-2 font-mono text-[13px]">
                <Badge tone="ink" className="uppercase">
                  {current.method}
                </Badge>
                {current.path}
              </p>
              {current.op.summary ? <h3 className="t-heading-20">{current.op.summary}</h3> : null}
              {current.op.description ? (
                <p className="max-w-[72ch] whitespace-pre-line text-copy-14 text-ink-2">
                  {current.op.description}
                </p>
              ) : null}
            </div>
            <dl className="grid gap-1 text-label-13 font-normal text-ink-2">
              <div className="flex flex-wrap gap-2">
                <dt className="text-ink-3">{t('v2.dev.docs.base')}</dt>
                <dd className="font-mono text-[12.5px]">{base}</dd>
              </div>
              <dd>{t('v2.dev.docs.auth')}</dd>
              <dd>
                <a
                  href={specHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-accent-text underline underline-offset-2"
                >
                  {t('v2.dev.docs.spec')}
                </a>
              </dd>
            </dl>
            {current.op.parameters?.length ? (
              <div className="grid gap-2">
                <h4 className="t-heading-16">{t('v2.dev.docs.params')}</h4>
                <table className="w-full text-left text-copy-14">
                  <tbody>
                    {current.op.parameters.map((p) => (
                      <tr key={`${p.in}-${p.name}`} className="border-t border-line align-top">
                        <td className="py-2 pr-3 font-mono text-[12.5px]">
                          {p.name}
                          {p.required ? (
                            <span className="ml-1.5 font-sans text-label-12 text-accent-text">
                              {t('v2.dev.docs.required')}
                            </span>
                          ) : null}
                        </td>
                        <td className="py-2 pr-3 text-label-12 text-ink-3">
                          {p.in} · {p.schema?.type ?? '—'}
                        </td>
                        <td className="py-2 text-ink-2">{p.description ?? ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {body !== undefined ? (
              <div className="grid gap-2">
                <h4 className="t-heading-16">{t('v2.dev.docs.body')}</h4>
                <Code>{JSON.stringify(body, null, 2)}</Code>
              </div>
            ) : null}
            <div className="grid gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="t-heading-16">{t('v2.dev.docs.examples')}</h4>
                <Segmented
                  size="sm"
                  label={t('v2.dev.docs.examples')}
                  value={lang}
                  onChange={setLang}
                  options={[
                    { value: 'curl', label: 'curl' },
                    { value: 'js', label: 'JavaScript' },
                    { value: 'py', label: 'Python' },
                  ]}
                />
              </div>
              <Code>{ex[lang]}</Code>
              <CopyButton
                value={ex[lang]}
                label={t('v2.dev.docs.copy')}
                done={t('v2.dev.docs.copied')}
                className="justify-self-start"
              />
            </div>
            {current.op.responses ? (
              <div className="grid gap-2">
                <h4 className="t-heading-16">{t('v2.dev.docs.responses')}</h4>
                <ul className="grid gap-1 text-copy-14">
                  {Object.entries(current.op.responses).map(([code, r]) => (
                    <li key={code} className="flex gap-3">
                      <span
                        className={cn(
                          'w-10 font-mono text-[12.5px] font-semibold',
                          code.startsWith('2') ? 'text-ok' : 'text-warn',
                        )}
                      >
                        {code}
                      </span>
                      <span className="text-ink-2">{r.description ?? ''}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </Panel>
      ) : null}
    </div>
  );
}

/* --------------------------------- Webhooks --------------------------------- */
function WebhooksTab({ disabled }: { disabled: boolean }) {
  const t = useT();
  const fmt = useFormat();
  const hooks = useV2<{ items: Webhook[] }>(V2.webhooks);
  const [sel, setSel] = React.useState<string | null>(null);
  const current = hooks.data?.items.find((h) => h.id === sel) ?? hooks.data?.items[0] ?? null;
  const deliveries = useV2<{ items: Delivery[] }>(current ? V2.deliveries(current.id) : null);
  const [open, setOpen] = React.useState(false);
  const [url, setUrl] = React.useState('');
  const [desc, setDesc] = React.useState('');
  const [events, setEvents] = React.useState<string[]>(['prospect.delivered']);
  const [secret, setSecret] = React.useState<string | null>(null);
  const [del, setDel] = React.useState<Webhook | null>(null);
  const [busy, setBusy] = React.useState(false);
  const urlOk = /^https:\/\//i.test(url.trim()) && !!safeHref(url.trim());

  const run = async (
    p: Promise<{ error: { message?: string; code: string } | null }>,
    ok: MessageKey,
  ) => {
    const r = await p;
    if (r.error) return toast(r.error.message || t('v2.na.error', { code: r.error.code }));
    toast(t(ok));
    hooks.reload();
    deliveries.reload();
  };
  const create = async () => {
    setBusy(true);
    const r = await apiSend<{ webhook: Webhook; secret: string }>(V2.webhooks, 'POST', {
      url: url.trim(),
      description: desc.trim() || undefined,
      events,
    });
    setBusy(false);
    if (r.error) return toast(r.error.message || t('v2.na.error', { code: r.error.code }));
    setOpen(false);
    setUrl('');
    setDesc('');
    setSecret(r.data.secret);
    toast(t('v2.dev.webhooks.created'));
    hooks.reload();
  };
  const rotateSecret = async (h: Webhook) => {
    const r = await apiSend<{ secret: string }>(
      V2.webhookAction(h.id, 'rotate-secret'),
      'POST',
      {},
    );
    if (r.error) return toast(r.error.message || t('v2.na.error', { code: r.error.code }));
    setSecret(r.data.secret);
    toast(t('v2.dev.webhooks.secretRotated'));
  };

  const verify = `import { createHmac, timingSafeEqual } from 'node:crypto';

export function verify(secret, headers, rawBody) {
  const id = headers['webhook-id'];
  const ts = headers['webhook-timestamp'];
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const expected = Buffer.from(
    'v1,' + createHmac('sha256', key).update(\`\${id}.\${ts}.\${rawBody}\`).digest('base64'),
  );
  return headers['webhook-signature'].split(' ').some((s) => {
    const got = Buffer.from(s);
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}`;

  return (
    <div className="grid gap-4">
      <Panel aria-labelledby="h-hooks">
        <PanelHeader>
          <div className="min-w-0 flex-1">
            <PanelTitle id="h-hooks">{t('v2.dev.webhooks.title')}</PanelTitle>
            <p className="text-label-12 font-normal text-ink-3">{t('v2.dev.webhooks.lede')}</p>
          </div>
          {!hooks.unavailable ? (
            <Button variant="primary" onClick={() => setOpen(true)} disabled={disabled}>
              <Plus className="size-4" strokeWidth={1.75} aria-hidden />
              {t('v2.dev.webhooks.new')}
            </Button>
          ) : null}
        </PanelHeader>
        <Gate
          bare
          loading={hooks.loading}
          error={hooks.error}
          unavailable={hooks.unavailable}
          reload={hooks.reload}
          art="flow"
        >
          {(hooks.data?.items ?? []).length === 0 ? (
            <EmptyState art="flow" title={t('v2.dev.webhooks.empty')}>
              {t('v2.dev.webhooks.emptyBody')}
            </EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {hooks.data!.items.map((h) => {
                const st = !h.enabled ? 'disabled' : h.failing ? 'failing' : 'active';
                return (
                  <li
                    key={h.id}
                    className={cn('grid gap-2 px-4 py-3', current?.id === h.id && 'bg-canvas/70')}
                  >
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setSel(h.id)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <WebhookIcon
                          className="size-4 shrink-0 text-ink-3"
                          strokeWidth={1.75}
                          aria-hidden
                        />
                        <span className="truncate font-mono text-[12.5px]">{h.url}</span>
                      </button>
                      <Status
                        tone={st === 'active' ? 'ok' : st === 'failing' ? 'bad' : 'none'}
                        soft
                      >
                        {t(`v2.dev.webhooks.state.${st}`)}
                      </Status>
                      <Switch
                        aria-label={
                          h.enabled ? t('v2.dev.webhooks.disable') : t('v2.dev.webhooks.enable')
                        }
                        checked={h.enabled}
                        disabled={disabled}
                        onCheckedChange={(v) =>
                          void run(
                            apiSend(V2.webhook(h.id), 'PATCH', { enabled: v }),
                            v ? 'v2.dev.webhooks.enabled' : 'v2.dev.webhooks.disabled',
                          )
                        }
                      />
                    </div>
                    {h.description ? (
                      <p className="text-copy-14 text-ink-2">{h.description}</p>
                    ) : null}
                    {!h.enabled && h.disabledReason ? (
                      <p className="text-label-12 font-normal text-bad">
                        {t(`v2.dev.webhooks.reason.${h.disabledReason}` as MessageKey)}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {h.events.map((e) => (
                        <Badge
                          key={e}
                          tone="outline"
                          title={t(`v2.dev.webhooks.eventNames.${msgId(e)}` as MessageKey)}
                        >
                          {e}
                        </Badge>
                      ))}
                      <span className="ml-auto flex gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={disabled}
                          onClick={() =>
                            void run(
                              apiSend(V2.webhookAction(h.id, 'test'), 'POST', {}),
                              'v2.dev.webhooks.tested',
                            )
                          }
                        >
                          <Play className="size-3.5" strokeWidth={1.75} aria-hidden />
                          {t('v2.dev.webhooks.test')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={disabled}
                          onClick={() => void rotateSecret(h)}
                        >
                          <RefreshCw className="size-3.5" strokeWidth={1.75} aria-hidden />
                          {t('v2.dev.webhooks.rotateSecret')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={disabled}
                          onClick={() => setDel(h)}
                          aria-label={t('v2.dev.webhooks.remove')}
                        >
                          <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden />
                        </Button>
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Gate>
      </Panel>

      {current ? (
        <Panel aria-labelledby="h-deliv">
          <PanelHeader>
            <PanelTitle id="h-deliv">{t('v2.dev.webhooks.deliveries')}</PanelTitle>
            <span className="ml-auto truncate font-mono text-[12px] text-ink-3">{current.url}</span>
          </PanelHeader>
          <Gate
            bare
            loading={deliveries.loading}
            error={deliveries.error}
            unavailable={deliveries.unavailable}
            reload={deliveries.reload}
            rows={4}
          >
            {(deliveries.data?.items ?? []).length === 0 ? (
              <p className="px-4 py-4 text-copy-14 text-ink-3">
                {t('v2.dev.webhooks.noDeliveries')}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] text-left text-copy-14">
                  <thead className="text-label-12 text-ink-3">
                    <tr className="border-b border-line">
                      {(['at', 'event', 'status', 'attempts', 'duration'] as const).map((c) => (
                        <th key={c} className="px-4 py-2 font-normal">
                          {t(`v2.dev.webhooks.cols.${c}`)}
                        </th>
                      ))}
                      <th className="px-4 py-2">
                        <span className="sr-only">{t('v2.dev.webhooks.replay')}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {deliveries.data!.items.map((d) => {
                      const ok = !!d.status && d.status >= 200 && d.status < 300;
                      return (
                        <tr key={d.id} className="border-b border-line last:border-0">
                          <td className="px-4 py-2.5 text-ink-2 tnum">
                            {new Date(d.createdAt).toLocaleString(fmt.tag, {
                              dateStyle: 'short',
                              timeStyle: 'medium',
                            })}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[12.5px]">{d.event}</td>
                          <td className="px-4 py-2.5">
                            <Status tone={ok ? 'ok' : 'bad'}>{d.status ?? '—'}</Status>
                          </td>
                          <td className="px-4 py-2.5 tnum">{fmt.n(d.attempts)}</td>
                          <td className="px-4 py-2.5 tnum text-ink-2">
                            {d.durationMs != null ? `${fmt.n(d.durationMs)} ms` : '—'}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={disabled}
                              onClick={() =>
                                void run(
                                  apiSend(V2.replay(current.id, d.id), 'POST', {}),
                                  'v2.dev.webhooks.replayed',
                                )
                              }
                            >
                              <RotateCcw className="size-3.5" strokeWidth={1.75} aria-hidden />
                              {t('v2.dev.webhooks.replay')}
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Gate>
        </Panel>
      ) : null}

      <Panel aria-labelledby="h-verify">
        <PanelHeader>
          <PanelTitle id="h-verify">{t('v2.dev.webhooks.verifyTitle')}</PanelTitle>
        </PanelHeader>
        <div className="p-4">
          <Code>{verify}</Code>
        </div>
      </Panel>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('v2.dev.webhooks.new')}</DialogTitle>
            <DialogDescription>{t('v2.dev.webhooks.lede')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field
              id="w-url"
              label={t('v2.dev.webhooks.url')}
              error={url && !urlOk ? t('v2.dev.webhooks.urlInvalid') : undefined}
            >
              <Input
                type="url"
                inputMode="url"
                placeholder="https://"
                maxLength={500}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </Field>
            <Field id="w-desc" label={t('v2.dev.webhooks.description')}>
              <Input maxLength={120} value={desc} onChange={(e) => setDesc(e.target.value)} />
            </Field>
            <fieldset className="grid gap-1.5">
              <legend className="mb-1 text-label-13">{t('v2.dev.webhooks.events')}</legend>
              {EVENTS.map((e) => (
                <label key={e} className="flex items-start gap-2 text-copy-14">
                  <Checkbox
                    className="mt-0.5"
                    checked={events.includes(e)}
                    onCheckedChange={(v) =>
                      setEvents((x) => (v === true ? [...x, e] : x.filter((y) => y !== e)))
                    }
                  />
                  <span>
                    {t(`v2.dev.webhooks.eventNames.${msgId(e)}` as MessageKey)}
                    <span className="ml-2 font-mono text-[11.5px] text-ink-3">{e}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {t('v2.today.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void create()}
              disabled={busy || !urlOk || events.length === 0}
            >
              {t('v2.dev.webhooks.create')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <SecretOnce
        secret={secret}
        title={t('v2.dev.webhooks.secret')}
        body={t('v2.dev.webhooks.secretOnce')}
        onClose={() => setSecret(null)}
      />
      <Confirm
        open={!!del}
        onOpenChange={(o) => !o && setDel(null)}
        title={t('v2.dev.webhooks.remove')}
        body={t('v2.dev.webhooks.removeConfirm')}
        confirm={t('v2.dev.webhooks.remove')}
        cancel={t('v2.today.cancel')}
        danger
        onConfirm={() => {
          const h = del;
          setDel(null);
          if (h) void run(apiSend(V2.webhook(h.id), 'DELETE'), 'v2.dev.webhooks.removed');
        }}
      />
    </div>
  );
}

/* ------------------------------------ MCP ------------------------------------ */
const MCP_TOOLS = [
  'search_index',
  'get_company',
  'enrich',
  'create_campaign',
  'launch_campaign',
  'get_prospects',
  'get_signals',
  'check_contact_rules',
  'draft_message',
  'add_suppression',
  'create_mission',
  'list_today',
] as const;

function McpTab() {
  const t = useT();
  const [url, setUrl] = React.useState('');
  const [state, setState] = React.useState<'loading' | 'ready' | 'unavailable'>('loading');
  React.useEffect(() => {
    // L'adresse est publiée par la spécification (x-mcp-url) ; sinon l'adresse par défaut du serveur.
    void apiFetch<OpenApi & { 'x-mcp-url'?: string }>(V2.openapi).then((r) => {
      if (r.error && !isUnavailable(r.error)) return setState('unavailable');
      const fromSpec = r.data?.['x-mcp-url']
        ? safeHref(new URL(r.data['x-mcp-url'], window.location.origin).toString())
        : null;
      setUrl(fromSpec ?? `${window.location.origin}/api/mcp`);
      setState(r.data ? 'ready' : 'unavailable');
    });
  }, []);
  const cursor = `{
  "mcpServers": {
    "scoutra": {
      "url": "${url}",
      "headers": { "Authorization": "Bearer sk_live_…" }
    }
  }
}`;
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
      <Panel>
        <div className="grid gap-5 p-4 sm:p-6">
          <div className="grid gap-1">
            <h3 className="t-heading-20">{t('v2.dev.mcp.title')}</h3>
            <p className="max-w-[68ch] text-copy-14 text-ink-2">{t('v2.dev.mcp.lede')}</p>
          </div>
          {state === 'unavailable' ? (
            <NotYet art="plug" className="px-0" />
          ) : (
            <>
              <div className="grid gap-1.5">
                <p className="text-label-13">{t('v2.dev.mcp.url')}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Code className="min-w-0 flex-1">{url || '…'}</Code>
                  {url ? (
                    <CopyButton
                      value={url}
                      label={t('v2.dev.docs.copy')}
                      done={t('v2.dev.docs.copied')}
                    />
                  ) : null}
                </div>
                <p className="text-label-12 font-normal text-ink-3">{t('v2.dev.mcp.key')}</p>
              </div>
              <ol className="grid gap-4">
                <li className="grid gap-1.5">
                  <h4 className="t-heading-16">{t('v2.dev.mcp.clients.claude')}</h4>
                  <p className="text-copy-14 text-ink-2">{t('v2.dev.mcp.clients.claudeSteps')}</p>
                </li>
                <li className="grid gap-1.5">
                  <h4 className="t-heading-16">{t('v2.dev.mcp.clients.cursor')}</h4>
                  <p className="text-copy-14 text-ink-2">{t('v2.dev.mcp.clients.cursorSteps')}</p>
                  <Code>{cursor}</Code>
                </li>
                <li className="grid gap-1.5">
                  <h4 className="t-heading-16">{t('v2.dev.mcp.clients.other')}</h4>
                  <p className="text-copy-14 text-ink-2">{t('v2.dev.mcp.clients.otherSteps')}</p>
                </li>
              </ol>
              <p className="text-label-12 font-normal text-ink-3">{t('v2.dev.mcp.revoke')}</p>
            </>
          )}
        </div>
      </Panel>
      <Panel aria-labelledby="h-mcp-tools">
        <PanelHeader>
          <PanelTitle id="h-mcp-tools">{t('v2.dev.mcp.tools')}</PanelTitle>
        </PanelHeader>
        <ul className="divide-y divide-line">
          {MCP_TOOLS.map((tool) => (
            <li key={tool} className="grid gap-0.5 px-4 py-2.5">
              <span className="font-mono text-[12.5px]">{tool}</span>
              <span className="text-label-12 font-normal text-ink-3">
                {t(`v2.dev.mcp.toolNames.${tool}`)}
              </span>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

/* ------------------------------------ n8n ------------------------------------ */
/** Modèles fournis avec le nœud (docs/integrations/n8n, copiés dans public/n8n) ; aucun secret. */
const FLOWS = [
  ['sheets', '/n8n/companies-to-google-sheets.json'],
  ['slack', '/n8n/delivered-prospect-to-slack.json'],
  ['optout', '/n8n/unsubscribe-form-to-optout.json'],
] as const;

function N8nTab() {
  const t = useT();
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start">
      <Panel>
        <div className="grid gap-4 p-4 sm:p-6">
          <div className="grid gap-1">
            <h3 className="t-heading-20">{t('v2.dev.n8n.title')}</h3>
            <p className="text-copy-14 text-ink-2">{t('v2.dev.n8n.lede')}</p>
          </div>
          <ol className="grid gap-3 text-copy-14">
            <li className="grid gap-1.5">
              <span className="font-semibold">{t('v2.dev.n8n.install')}</span>
              <span className="text-ink-2">{t('v2.dev.n8n.installSteps')}</span>
              <Code>
                {
                  'cd packages/n8n-nodes-scoutra && pnpm build\ncp -r package.json dist ~/.n8n/custom/n8n-nodes-scoutra/'
                }
              </Code>
            </li>
            <li className="text-ink-2">{t('v2.dev.n8n.credentials')}</li>
          </ol>
          <p className="text-label-12 font-normal text-ink-3">{t('v2.dev.n8n.selfHosted')}</p>
        </div>
      </Panel>
      <Panel aria-labelledby="h-n8n-tpl">
        <PanelHeader>
          <PanelTitle id="h-n8n-tpl">{t('v2.dev.n8n.templates')}</PanelTitle>
        </PanelHeader>
        <ul className="divide-y divide-line">
          {FLOWS.map(([f, href]) => (
            <li key={f} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-label-14 font-semibold">{t(`v2.dev.n8n.flows.${f}.title`)}</p>
                <p className="text-copy-14 text-ink-2">{t(`v2.dev.n8n.flows.${f}.body`)}</p>
              </div>
              <a
                href={href}
                download
                className={buttonVariants({ variant: 'secondary', size: 'sm' })}
              >
                <Download className="size-3.5" strokeWidth={1.75} aria-hidden />
                {t('v2.dev.n8n.download')}
              </a>
            </li>
          ))}
        </ul>
        <p className="border-t border-line px-4 py-3 text-label-12 font-normal text-ink-3">
          {t('v2.dev.n8n.noSend')}
        </p>
      </Panel>
    </div>
  );
}
