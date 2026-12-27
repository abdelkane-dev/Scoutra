'use client';
import * as React from 'react';
import Link from 'next/link';
import { PlugZap, RefreshCw } from 'lucide-react';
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
  Field,
  Input,
  Label,
  Panel,
  PanelHeader,
  PanelTitle,
  Status,
  Switch,
  buttonVariants,
  cn,
  toast,
} from '@scoutra/ui';
import type { MessageKey } from '@scoutra/i18n';
import { apiSend, type ApiError } from '@/lib/api';
import {
  HUB,
  configFields,
  credentialFields,
  rightsKind,
  type ManagedConnection,
  type Connector,
  type FieldSpec,
  type HubCatalog,
} from '@/lib/hub-api';
import { useFormat, useT } from '@/lib/i18n/client';
import { safeHref } from '@/lib/safe-url';
import { useV2 } from '@/lib/v2-api';
import { usePerm } from '../app-provider';
import { Code, Confirm, CopyButton, Gate, useRelative } from '../v2/shared';
import { Mapping } from './mapping';
import { OutreachSend } from './outreach';
import { Failures, Runs } from './history';
import { AccessNotice, CategoryTag, StateStatus, stateOf, useEventLabel } from './shared';

export function ConnectorDetail({ id }: { id: string }) {
  const hub = useV2<HubCatalog>(HUB.connectors);
  const t = useT();
  const c = hub.data?.items.find((x) => x.id === id);
  // Gardés ici : ils survivent au rechargement qui suit la connexion.
  const [inbound, setInbound] = React.useState<{ url: string; secret?: string } | null>(null);
  return (
    <Gate
      loading={hub.loading && !hub.data}
      error={hub.error}
      unavailable={hub.unavailable}
      reload={hub.reload}
    >
      {c ? (
        <Body c={c} notices={hub.data!.noticeEvents} reload={hub.reload} onInbound={setInbound} />
      ) : (
        <Panel className="p-5">
          <p className="text-copy-14">{t('hub.notFound')}</p>
        </Panel>
      )}
      <InboundDialog value={inbound} name={c?.name ?? id} onClose={() => setInbound(null)} />
    </Gate>
  );
}

/** Message d'erreur d'une action : celui du serveur (déjà traduit), sinon le code. */
export function useFail() {
  const t = useT();
  return (e: ApiError) => toast(e.message || t('v2.na.error', { code: e.code }));
}

function Body({
  c,
  notices,
  reload,
  onInbound,
}: {
  c: Connector;
  notices: string[];
  reload: () => void;
  onInbound: (v: { url: string; secret?: string }) => void;
}) {
  const t = useT();
  const fmt = useFormat();
  const relative = useRelative();
  const fail = useFail();
  const { can } = usePerm();
  const manage = can('integration:manage');
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<{ ok: boolean; code?: string } | null>(null);
  const [ask, setAsk] = React.useState(false);
  const [tick, setTick] = React.useState(0);
  // Réglages et santé ne sont renvoyés qu'à qui peut gérer la connexion.
  const conn = c.connection as ManagedConnection | null;
  const mapped = !!c.defaultMapping && c.capabilities.includes('push_prospect');

  const test = async () => {
    setBusy(true);
    const r = await apiSend<{ ok: boolean; code?: string }>(HUB.test(conn!.id), 'POST');
    setBusy(false);
    if (r.error) return fail(r.error);
    setResult(r.data);
    reload();
  };
  const disconnect = async () => {
    setAsk(false);
    const r = await apiSend(HUB.connection(conn!.id), 'DELETE');
    if (r.error) return fail(r.error);
    setResult(null);
    toast(t('hub.disconnect.done', { name: c.name }));
    reload();
  };

  return (
    <div className="grid gap-4">
      <AccessNotice />
      <Panel className="grid gap-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <CategoryTag category={c.category} />
          <Badge tone="outline">{t(`hub.auth.${c.auth}`)}</Badge>
          {c.auth === 'public_api' ? null : <StateStatus state={stateOf(c)} />}
          {manage && conn ? (
            <span className="ml-auto flex flex-wrap gap-2">
              <Button variant="secondary" disabled={busy} onClick={() => void test()}>
                <PlugZap aria-hidden strokeWidth={1.75} />
                {t('hub.test.button')}
              </Button>
              <Button variant="ghost" onClick={() => setAsk(true)}>
                {t('hub.disconnect.button')}
              </Button>
            </span>
          ) : null}
        </div>
        <p className="max-w-[72ch] text-copy-16">{t(`hub.tools.${c.id}.body` as MessageKey)}</p>
        <p className="text-label-13 font-normal text-ink-3">
          {t('hub.cost')} : {t(`hub.tools.${c.id}.cost` as MessageKey)}
        </p>
        <div role="status">
          {result ? (
            <Status tone={result.ok ? 'ok' : 'bad'} className="whitespace-normal">
              {result.ok ? t('hub.test.ok') : t('hub.test.fail', { code: result.code ?? 'error' })}
            </Status>
          ) : null}
        </div>
        {conn?.health ? (
          <ul className="grid gap-1 text-label-13 font-normal text-ink-2">
            {conn.health.lastSuccessAt ? (
              <li>
                {t('hub.health.lastSuccess', {
                  when: relative(conn.health.lastSuccessAt, fmt.tag),
                })}
              </li>
            ) : null}
            {conn.health.lastErrorCode ? (
              <li className="text-bad">
                {t('hub.health.lastError', {
                  when: relative(conn.health.lastErrorAt, fmt.tag),
                  code: conn.health.lastErrorCode,
                })}
              </li>
            ) : null}
            {conn.health.pausedUntil ? (
              <li>
                {t('hub.health.paused', {
                  when: new Date(conn.health.pausedUntil).toLocaleString(fmt.tag),
                })}
              </li>
            ) : null}
          </ul>
        ) : null}
      </Panel>

      <div className="grid gap-4 xl:grid-cols-2 xl:items-start">
        <Panel aria-labelledby="h-cap">
          <PanelHeader>
            <PanelTitle id="h-cap">{t('hub.detail.capabilities')}</PanelTitle>
          </PanelHeader>
          <ul className="divide-y divide-line">
            {c.capabilities.map((k) => (
              <li key={k} className="px-4 py-2.5 text-copy-14">
                {t(`hub.capabilities.${k}`)}
              </li>
            ))}
          </ul>
          <div className="grid gap-1 border-t border-line px-4 py-3">
            <h3 className="text-label-13">{t('hub.detail.data')}</h3>
            <p className="text-copy-14 text-ink-2">{t(`hub.rights.${rightsKind(c)}`)}</p>
            {c.category === 'crm' || c.category === 'data' ? (
              <p className="text-copy-14 text-ink-2">{t('hub.detail.existing')}</p>
            ) : null}
            {['crm', 'data', 'outreach'].includes(c.category) ? (
              <p className="text-copy-14 text-ink-2">{t('hub.detail.optout')}</p>
            ) : null}
            {c.id === 'mailchimp' ? (
              <p className="text-copy-14 text-ink-2">{t('hub.detail.consent')}</p>
            ) : null}
            <p className="text-label-12 font-normal text-ink-3">
              {t('hub.detail.rate', { n: c.rateLimitPerMinute })}
            </p>
          </div>
        </Panel>
        {c.auth === 'public_api' ? (
          <DevSteps name={c.name} />
        ) : manage ? (
          <Connect c={c} notices={notices} reload={reload} onInbound={onInbound} />
        ) : null}
      </div>

      {conn && manage ? (
        <>
          {mapped ? <Mapping key={conn.id} c={c} conn={conn} reload={reload} /> : null}
          <Rules
            key={`rules-${conn.id}`}
            c={c}
            conn={conn}
            notices={notices}
            reload={reload}
            onQueued={() => setTick((n) => n + 1)}
          />
          {c.category === 'outreach' && can('prospect:export') && conn.status === 'connected' ? (
            <OutreachSend conn={conn} name={c.name} onQueued={() => setTick((n) => n + 1)} />
          ) : null}
          <Runs key={`${conn.id}-${tick}`} conn={conn} />
          <Failures conn={conn} />
        </>
      ) : null}

      <Confirm
        open={ask}
        onOpenChange={setAsk}
        title={t('hub.disconnect.title', { name: c.name })}
        body={t('hub.disconnect.body', { name: c.name })}
        confirm={t('hub.disconnect.button')}
        cancel={t('hub.cancel')}
        danger
        onConfirm={() => void disconnect()}
      />
    </div>
  );
}

function DevSteps({ name }: { name: string }) {
  const t = useT();
  return (
    <Panel aria-labelledby="h-conn">
      <PanelHeader>
        <PanelTitle id="h-conn">{t('hub.connect.title')}</PanelTitle>
      </PanelHeader>
      <Steps
        items={[
          t('hub.dev.stepKey'),
          t('hub.dev.stepHook', { name }),
          t('hub.dev.stepAct', { name }),
        ]}
      />
      <div className="px-4 pb-4">
        <Link href="/settings/developers" className={buttonVariants({ variant: 'primary' })}>
          {t('hub.dev.configure')}
        </Link>
      </div>
    </Panel>
  );
}

function Steps({ items }: { items: string[] }) {
  return (
    <ol className="grid gap-2 px-4 py-4">
      {items.map((s, i) => (
        <li key={s} className="flex gap-3 text-copy-14">
          <span
            className="grid size-6 shrink-0 place-items-center rounded-full border border-line-strong text-label-12 tnum"
            aria-hidden
          >
            {i + 1}
          </span>
          {s}
        </li>
      ))}
    </ol>
  );
}

/** Connexion selon le type d'accès. Les secrets saisis ne sont jamais réaffichés. */
function Connect({
  c,
  notices,
  reload,
  onInbound,
}: {
  c: Connector;
  notices: string[];
  reload: () => void;
  onInbound: (v: { url: string; secret?: string }) => void;
}) {
  const t = useT();
  const fail = useFail();
  const label = useEventLabel();
  const [busy, setBusy] = React.useState(false);
  const [replace, setReplace] = React.useState(false);
  const isNotify = c.capabilities.includes('notify');
  const [events, setEvents] = React.useState<string[]>(
    c.connection?.events?.length
      ? c.connection.events
      : ['prospect.delivered', 'meeting.booked', 'message.replied'],
  );
  const conn = c.connection as ManagedConnection | null;
  const creds = credentialFields(c);
  const configs = configFields(c.id);

  const header = (
    <PanelHeader>
      <PanelTitle id="h-conn">{t('hub.connect.title')}</PanelTitle>
    </PanelHeader>
  );

  if (c.auth === 'oauth2') {
    const start = async () => {
      setBusy(true);
      const r = await apiSend<{ url: string }>(HUB.oauth, 'POST', { connector: c.id });
      setBusy(false);
      if (r.error) return fail(r.error);
      const url = safeHref(r.data.url);
      if (!url?.startsWith('https://')) return toast(t('v2.na.error', { code: 'url' }));
      window.location.assign(url);
    };
    return (
      <Panel aria-labelledby="h-conn">
        {header}
        {c.configured ? (
          <>
            <Steps
              items={[
                t('hub.connect.oauthStep1', { name: c.name }),
                t('hub.connect.oauthStep2'),
                t('hub.connect.oauthStep3'),
              ]}
            />
            <div className="grid gap-3 px-4 pb-4">
              <Button
                variant={conn?.status === 'connected' ? 'secondary' : 'primary'}
                className="justify-self-start max-sm:h-11"
                disabled={busy}
                onClick={() => void start()}
              >
                {t('hub.connect.oauthButton', { name: c.name })}
              </Button>
              <p className="text-label-12 font-normal text-ink-3 [overflow-wrap:anywhere]">
                {t('hub.connect.scopes')} : {c.scopes.join(', ')}
              </p>
            </div>
          </>
        ) : (
          <div className="grid gap-3 px-4 py-4">
            <p className="text-copy-14">{t('hub.connect.platform', { name: c.name })}</p>
            <CallbackUrl />
          </div>
        )}
      </Panel>
    );
  }

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const read = (specs: FieldSpec[], prefix: string) =>
      Object.fromEntries(
        specs.flatMap((f) => {
          const v = String(data.get(`${prefix}.${f.name}`) ?? '').trim();
          return v ? [[f.name, f.numeric ? Number(v) : v]] : [];
        }),
      );
    setBusy(true);
    const r = await apiSend<{ inbound?: { url: string; secret?: string } }>(
      HUB.connections,
      'POST',
      {
        connector: c.id,
        credentials: read(creds, 'cred'),
        config: {
          ...(conn?.config ?? {}),
          ...read(configs, 'config'),
          ...(isNotify ? { events } : {}),
        },
      },
    );
    setBusy(false);
    form.reset();
    if (r.error) return fail(r.error);
    toast(t('hub.connect.done', { name: c.name }));
    setReplace(false);
    if (r.data.inbound) onInbound(r.data.inbound);
    reload();
  };

  const step =
    c.id === 'calcom'
      ? t('hub.connect.calcomStep')
      : c.auth === 'webhook_entrant'
        ? t('hub.connect.hookStep', { name: c.name })
        : t('hub.connect.keyStep', { name: c.name });
  const open = !conn || replace || conn.status !== 'connected';
  return (
    <Panel aria-labelledby="h-conn">
      {header}
      {!open ? (
        <div className="px-4 py-4">
          <Button variant="secondary" className="max-sm:h-11" onClick={() => setReplace(true)}>
            {t('hub.connect.reconnect')}
          </Button>
        </div>
      ) : (
        <form className="grid gap-4 px-4 py-4" autoComplete="off" onSubmit={submit}>
          <p className="text-copy-14 text-ink-2">{step}</p>
          {creds.map((f) => (
            <FieldInput key={f.name} spec={f} prefix="cred" />
          ))}
          {configs.map((f) => (
            <FieldInput
              key={f.name}
              spec={f}
              prefix="config"
              initial={conn?.config?.[f.name] as string | number | undefined}
            />
          ))}
          {isNotify ? (
            <Events all={notices} value={events} onChange={setEvents} label={label} />
          ) : null}
          <Button
            type="submit"
            variant="primary"
            className="justify-self-start max-sm:h-11"
            disabled={busy}
          >
            {busy ? t('hub.connect.submitting') : t('hub.connect.submit')}
          </Button>
        </form>
      )}
    </Panel>
  );
}

function FieldInput({
  spec,
  prefix,
  initial,
}: {
  spec: FieldSpec;
  prefix: string;
  initial?: string | number;
}) {
  const t = useT();
  return (
    <Field id={`${prefix}-${spec.name}`} label={t(`hub.fields.${spec.name}` as MessageKey)}>
      <Input
        name={`${prefix}.${spec.name}`}
        type={spec.secret ? 'password' : spec.numeric ? 'number' : 'text'}
        autoComplete={spec.secret ? 'new-password' : 'off'}
        spellCheck={false}
        required={!spec.optional}
        defaultValue={initial}
        maxLength={1000}
        className="max-sm:h-11"
      />
    </Field>
  );
}

function Events({
  all,
  value,
  onChange,
  label,
}: {
  all: string[];
  value: string[];
  onChange: (v: string[]) => void;
  label: (e: string) => string;
}) {
  const t = useT();
  return (
    <fieldset className="grid gap-1">
      <legend className="mb-1 text-label-13">{t('hub.rules.events')}</legend>
      {all.map((e) => (
        <Label key={e} className="flex min-h-8 items-center gap-2.5 font-normal max-sm:min-h-11">
          <Checkbox
            checked={value.includes(e)}
            onCheckedChange={(on) =>
              onChange(on === true ? [...value, e] : value.filter((x) => x !== e))
            }
          />
          {label(e)}
        </Label>
      ))}
    </fieldset>
  );
}

function CallbackUrl() {
  const t = useT();
  const [url, setUrl] = React.useState<string>(HUB.callback);
  React.useEffect(() => setUrl(`${window.location.origin}${HUB.callback}`), []);
  return (
    <div className="grid gap-1.5">
      <p className="text-label-13">{t('hub.connect.callback')}</p>
      <Code>{url}</Code>
      <CopyButton
        value={url}
        label={t('hub.connect.copy')}
        done={t('hub.connect.copied')}
        className="justify-self-start"
      />
    </div>
  );
}

function InboundDialog({
  value,
  name,
  onClose,
}: {
  value: { url: string; secret?: string } | null;
  name: string;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('hub.connect.inboundTitle')}</DialogTitle>
          <DialogDescription>{t('hub.connect.inboundBody', { name })}</DialogDescription>
        </DialogHeader>
        {value ? (
          <div className="grid gap-3">
            {[value.url, value.secret].map((v, i) =>
              v ? (
                <div key={v} className="grid gap-1.5">
                  <p className="text-label-13">
                    {t(i === 0 ? 'hub.connect.inboundTitle' : 'hub.connect.secret')}
                  </p>
                  <Code className="whitespace-pre-wrap [overflow-wrap:anywhere]">{v}</Code>
                  <CopyButton
                    value={v}
                    label={t('hub.connect.copy')}
                    done={t('hub.connect.copied')}
                    className="justify-self-start"
                  />
                </div>
              ) : null,
            )}
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="primary" onClick={onClose}>
            {t('hub.connect.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Rules({
  c,
  conn,
  notices,
  reload,
  onQueued,
}: {
  c: Connector;
  conn: ManagedConnection;
  notices: string[];
  reload: () => void;
  onQueued: () => void;
}) {
  const t = useT();
  const fail = useFail();
  const label = useEventLabel();
  const { can } = usePerm();
  const [cfg, setCfg] = React.useState(conn.config);
  const [events, setEvents] = React.useState(conn.events);
  const [busy, setBusy] = React.useState(false);
  const records = c.category === 'crm' || c.category === 'data';
  const notify = c.capabilities.includes('notify');
  const toggles = records
    ? ([
        'autoPush',
        ...(c.capabilities.includes('sync_activity') ? (['syncActivity'] as const) : []),
        'overwrite',
      ] as const)
    : [];
  const note = records
    ? null
    : notify
      ? null
      : c.category === 'outreach'
        ? t('hub.rules.outreach')
        : c.category === 'calendar'
          ? t('hub.rules.calendar')
          : c.category === 'messaging'
            ? t('hub.rules.whatsapp')
            : t('hub.rules.enrich');

  const save = async () => {
    setBusy(true);
    // PATCH remplace tous les réglages : on repart de l'état du serveur (mappage compris).
    const next: Record<string, unknown> = { ...conn.config };
    for (const k of toggles) next[k] = cfg[k] === true;
    if (notify) next.events = events.filter((e) => notices.includes(e));
    const r = await apiSend(HUB.connection(conn.id), 'PATCH', { config: next });
    setBusy(false);
    if (r.error) return fail(r.error);
    toast(t('hub.rules.saved'));
    reload();
  };
  const sync = async (kind: 'push' | 'pull') => {
    setBusy(true);
    const r = await apiSend(HUB.sync(conn.id), 'POST', { kind });
    setBusy(false);
    if (r.error) return fail(r.error);
    toast(t('hub.sync.queued'));
    onQueued();
  };

  return (
    <Panel aria-labelledby="h-rules">
      <PanelHeader>
        <div className="min-w-0 flex-1">
          <PanelTitle id="h-rules">{t('hub.rules.title')}</PanelTitle>
        </div>
        {records && can('prospect:export') && conn.status === 'connected' ? (
          <span className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void sync('push')}>
              <RefreshCw aria-hidden strokeWidth={1.75} />
              {t('hub.sync.push')}
            </Button>
            {c.capabilities.includes('pull_contacts') ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => void sync('pull')}
              >
                {t('hub.sync.pull')}
              </Button>
            ) : null}
          </span>
        ) : null}
      </PanelHeader>
      {note ? <p className="max-w-[72ch] px-4 py-4 text-copy-14">{note}</p> : null}
      {records || notify ? (
        <div className="grid gap-4 px-4 py-4">
          {toggles.map((k) => (
            <div key={k} className="flex items-start gap-3">
              <Switch
                id={`rule-${k}`}
                className="mt-0.5"
                checked={cfg[k] === true}
                onCheckedChange={(on) => setCfg((s) => ({ ...s, [k]: on }))}
              />
              <div className="grid gap-0.5">
                <Label htmlFor={`rule-${k}`} className="text-copy-14 font-normal">
                  {t(`hub.rules.${k}`)}
                </Label>
                {k === 'overwrite' ? (
                  <p className="text-label-12 font-normal text-ink-3">
                    {t('hub.rules.overwriteHint')}
                  </p>
                ) : null}
              </div>
            </div>
          ))}
          {notify ? (
            <Events all={notices} value={events} onChange={setEvents} label={label} />
          ) : null}
          <Button
            variant="secondary"
            className={cn('justify-self-start max-sm:h-11')}
            disabled={busy}
            onClick={() => void save()}
          >
            {t('hub.rules.save')}
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}
