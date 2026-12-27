'use client';
import * as React from 'react';
import Link from 'next/link';
import { Search, Send } from 'lucide-react';
import {
  Button,
  Checkbox,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Status,
  Textarea,
  toast,
} from '@scoutra/ui';
import type { MessageKey } from '@scoutra/i18n';
import { apiSend, type ApiError } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import { HUB, type HubCatalog } from '@/lib/hub-api';
import { useFormat, useT } from '@/lib/i18n/client';
import { usePerm } from './app-provider';

interface Prospect {
  id: string;
  deliveredAt?: string | null;
  individual?: boolean;
  websiteDomain: string | null;
}
interface Consent {
  hasPhone: boolean;
  consent: { source: string; proof: string; givenAt: string; revokedAt: string | null } | null;
}
const SOURCES = ['form', 'written', 'email', 'in_person', 'phone', 'other'] as const;

/** Message d'un refus : la raison précise traduite, sinon le message du serveur. */
function useRefusal() {
  const t = useT();
  return (e: ApiError) => {
    const reason = e.reason ?? e.issues?.[0]?.code;
    if (reason) {
      const key = `hub.fiche.reasons.${reason}` as MessageKey;
      const label = t(key);
      if (label !== key) return label;
    }
    return e.message || t('auth.errors.unknown');
  };
}

/** Actions qui sortent de la fiche : WhatsApp (avec consentement) et enrichissement à la demande. */
export function ProspectActions({
  prospect,
  channels,
  onChanged,
}: {
  prospect: Prospect;
  channels: { channel: string; outcome: string }[];
  onChanged: () => void;
}) {
  const t = useT();
  const { can } = usePerm();
  const hub = useApi<HubCatalog>(HUB.connectors);
  if (!prospect.deliveredAt)
    return <p className="text-copy-14 text-ink-3">{t('hub.fiche.notDelivered')}</p>;
  if (hub.loading) return <Skeleton className="h-24 w-full" />;
  if (hub.error)
    return (
      <p role="alert" className="text-copy-14 text-bad">
        {t('crm.loadError')}
      </p>
    );
  const connected = (hub.data?.items ?? []).filter((c) => c.connection?.status === 'connected');
  return (
    <div className="grid gap-6">
      {can('message:write') ? (
        <WhatsApp
          prospect={prospect}
          connectionId={connected.find((c) => c.id === 'whatsapp')?.connection?.id ?? null}
          outcome={channels.find((c) => c.channel === 'whatsapp')?.outcome}
          onChanged={onChanged}
        />
      ) : null}
      {can('contact:write') ? (
        <Enrich
          prospect={prospect}
          providers={connected
            .filter((c) => c.category === 'enrichment')
            .map((c) => ({ id: c.connection!.id, name: c.name }))}
          onChanged={onChanged}
        />
      ) : null}
    </div>
  );
}

function IntegrationsLink({ text }: { text: string }) {
  const t = useT();
  return (
    <p className="text-copy-14 text-ink-3">
      {text}{' '}
      <Link href="/integrations" className="text-accent-text underline">
        {t('hub.fiche.connect')}
      </Link>
    </p>
  );
}

function WhatsApp({
  prospect,
  connectionId,
  outcome,
  onChanged,
}: {
  prospect: Prospect;
  connectionId: string | null;
  outcome?: string;
  onChanged: () => void;
}) {
  const t = useT();
  const fmt = useFormat();
  const refusal = useRefusal();
  const url = `/api/optins?prospectId=${prospect.id}`;
  const status = useApi<Consent>(url);
  const [armed, setArmed] = React.useState(false);
  const c = status.data?.consent;
  const active = !!c && !c.revokedAt;
  const date = (v: string) => new Date(v).toLocaleDateString(fmt.tag, { dateStyle: 'medium' });

  const revoke = async () => {
    if (!armed) return setArmed(true);
    setArmed(false);
    const r = await apiSend(url, 'DELETE');
    if (r.error) return toast(refusal(r.error));
    toast(t('hub.fiche.revoked'));
    status.reload();
    onChanged();
  };

  return (
    <section aria-labelledby="pa-wa" className="grid gap-3">
      <h3 id="pa-wa" className="t-heading-16">
        {t('hub.fiche.whatsapp')}
      </h3>
      {outcome ? (
        <p className="text-label-12 font-normal text-ink-3">
          {t('hub.fiche.rule', { outcome: t(`crm.outcome.${outcome}` as MessageKey) })}
        </p>
      ) : null}
      {!status.data ? (
        status.error ? (
          <p role="alert" className="text-copy-14 text-bad">
            {refusal(status.error)}
          </p>
        ) : (
          <Skeleton className="h-16 w-full" />
        )
      ) : !status.data.hasPhone ? (
        <p className="text-copy-14 text-ink-3">{t('hub.fiche.noPhone')}</p>
      ) : (
        <>
          {active ? (
            <div className="grid gap-1.5 rounded-md border border-line px-3 py-2.5">
              <Status tone="ok">
                {t('hub.fiche.consentActive', {
                  date: date(c.givenAt),
                  source: t(`hub.fiche.sources.${c.source}` as MessageKey),
                })}
              </Status>
              <p className="text-label-13 font-normal text-ink-2">{c.proof}</p>
              <Button
                variant={armed ? 'danger' : 'ghost'}
                className="justify-self-start max-sm:h-11"
                onClick={() => void revoke()}
              >
                {armed ? t('hub.fiche.revokeConfirm') : t('hub.fiche.revoke')}
              </Button>
            </div>
          ) : (
            <ConsentForm
              prospectId={prospect.id}
              note={
                c?.revokedAt
                  ? t('hub.fiche.consentRevoked', { date: date(c.revokedAt) })
                  : t('hub.fiche.consentNone')
              }
              onDone={() => {
                status.reload();
                onChanged();
              }}
            />
          )}
          {!connectionId ? (
            <IntegrationsLink text={t('hub.fiche.notConnected')} />
          ) : active ? (
            <SendForm prospectId={prospect.id} connectionId={connectionId} onSent={onChanged} />
          ) : null}
        </>
      )}
    </section>
  );
}

function ConsentForm({
  prospectId,
  note,
  onDone,
}: {
  prospectId: string;
  note: string;
  onDone: () => void;
}) {
  const t = useT();
  const refusal = useRefusal();
  const now = new Date();
  const today = new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 10);
  const [source, setSource] = React.useState<(typeof SOURCES)[number]>('form');
  const [date, setDate] = React.useState(today);
  const [proof, setProof] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    // Aujourd'hui : l'instant présent (midi serait encore dans le futur le matin).
    const givenAt = date === today ? new Date() : new Date(`${date}T12:00:00`);
    const r = await apiSend('/api/optins', 'POST', {
      prospectId,
      source,
      proof: proof.trim(),
      givenAt: givenAt.toISOString(),
    });
    setBusy(false);
    if (r.error) return toast(refusal(r.error));
    toast(t('hub.fiche.recorded'));
    onDone();
  };

  return (
    <form onSubmit={(e) => void save(e)} className="grid gap-2 rounded-md border border-line p-3">
      <p className="text-copy-14 text-ink-2">{note}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="grid gap-1">
          <Label htmlFor="pa-source">{t('hub.fiche.source')}</Label>
          <Select value={source} onValueChange={(v) => setSource(v as typeof source)}>
            <SelectTrigger id="pa-source" className="max-sm:h-11">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SOURCES.map((s) => (
                <SelectItem key={s} value={s}>
                  {t(`hub.fiche.sources.${s}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="pa-date">{t('hub.fiche.date')}</Label>
          <Input
            id="pa-date"
            type="date"
            className="max-sm:h-11"
            max={today}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        </div>
      </div>
      <Label htmlFor="pa-proof">{t('hub.fiche.proof')}</Label>
      <Textarea
        id="pa-proof"
        rows={2}
        minLength={10}
        maxLength={300}
        value={proof}
        onChange={(e) => setProof(e.target.value)}
        aria-describedby="pa-proof-hint"
        required
      />
      <p id="pa-proof-hint" className="text-label-12 font-normal text-ink-3">
        {t('hub.fiche.proofHint')}
      </p>
      <Button type="submit" className="justify-self-start max-sm:h-11" disabled={busy}>
        {t('hub.fiche.record')}
      </Button>
    </form>
  );
}

function SendForm({
  prospectId,
  connectionId,
  onSent,
}: {
  prospectId: string;
  connectionId: string;
  onSent: () => void;
}) {
  const t = useT();
  const refusal = useRefusal();
  const templates = useApi<{ items: { name: string; language: string }[] }>(
    `${HUB.connection(connectionId)}/templates`,
  );
  const [picked, setPicked] = React.useState('');
  const [params, setParams] = React.useState('');
  const [confirm, setConfirm] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const lines = params
    .split('\n')
    .map((v) => v.trim())
    .filter(Boolean);
  const tooMany = lines.length > 10;

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const [template, language] = picked.split('|');
    setBusy(true);
    setError(null);
    const r = await apiSend(`${HUB.connection(connectionId)}/whatsapp`, 'POST', {
      prospectId,
      template,
      language,
      parameters: lines,
      confirm: true,
    });
    setBusy(false);
    setConfirm(false);
    if (r.error) return setError(refusal(r.error));
    toast(t('hub.fiche.sent'));
    onSent();
  };

  if (templates.error)
    return (
      <p role="alert" className="text-copy-14 text-bad">
        {refusal(templates.error)}
      </p>
    );
  if (!templates.data) return <Skeleton className="h-20 w-full" />;
  if (!templates.data.items.length)
    return <p className="text-copy-14 text-ink-3">{t('hub.fiche.noTemplate')}</p>;
  return (
    <form onSubmit={(e) => void send(e)} className="grid gap-2">
      <Label htmlFor="pa-template">{t('hub.fiche.template')}</Label>
      <Select
        value={picked}
        onValueChange={(v) => {
          setPicked(v);
          setConfirm(false);
        }}
      >
        <SelectTrigger id="pa-template" className="max-sm:h-11">
          <SelectValue placeholder={t('hub.fiche.templatePick')} />
        </SelectTrigger>
        <SelectContent>
          {templates.data.items.map((x) => (
            <SelectItem key={`${x.name}|${x.language}`} value={`${x.name}|${x.language}`}>
              {x.name} ({x.language})
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Label htmlFor="pa-params">{t('hub.fiche.params')}</Label>
      <Textarea
        id="pa-params"
        rows={2}
        maxLength={2000}
        value={params}
        onChange={(e) => {
          setParams(e.target.value);
          setConfirm(false);
        }}
        aria-describedby="pa-params-hint"
      />
      <p id="pa-params-hint" className="text-label-12 font-normal text-ink-3">
        {t('hub.fiche.paramsHint')}
      </p>
      {tooMany ? (
        <p role="alert" className="text-copy-14 text-bad">
          {t('hub.fiche.tooManyParams')}
        </p>
      ) : null}
      {picked ? (
        <div className="grid gap-1 rounded-md border border-line bg-canvas px-3 py-2.5 text-copy-14">
          <p className="font-medium">
            {t('hub.fiche.preview', { name: picked.replace('|', ' (') + ')' })}
          </p>
          {lines.length ? (
            <ol className="list-decimal pl-5">
              {lines.map((v, i) => (
                <li key={i} className="break-words">
                  {v}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-ink-3">{t('hub.fiche.noParams')}</p>
          )}
        </div>
      ) : null}
      <Label className="flex min-h-11 items-center gap-3 font-normal">
        <Checkbox checked={confirm} onCheckedChange={(v) => setConfirm(v === true)} />
        {t('hub.fiche.confirm')}
      </Label>
      {error ? (
        <p role="alert" className="text-copy-14 text-bad">
          {error}
        </p>
      ) : null}
      <Button
        type="submit"
        variant="primary"
        className="justify-self-start max-sm:h-11"
        disabled={busy || !picked || !confirm || tooMany}
      >
        <Send aria-hidden strokeWidth={1.75} />
        {t('hub.fiche.send')}
      </Button>
    </form>
  );
}

function Enrich({
  prospect,
  providers,
  onChanged,
}: {
  prospect: Prospect;
  providers: { id: string; name: string }[];
  onChanged: () => void;
}) {
  const t = useT();
  const refusal = useRefusal();
  const [picked, setPicked] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const provider = providers.find((p) => p.id === picked) ?? providers[0];
  const blocked = prospect.individual
    ? 'individual'
    : !prospect.websiteDomain
      ? 'no_website'
      : null;

  const run = async () => {
    if (!provider) return;
    setBusy(true);
    const r = await apiSend<{ contactsAdded: number }>(
      `${HUB.connection(provider.id)}/enrich`,
      'POST',
      { prospectId: prospect.id },
    );
    setBusy(false);
    if (r.error) return toast(refusal(r.error));
    toast(t('hub.fiche.enriched', { n: r.data.contactsAdded }));
    onChanged();
  };

  return (
    <section aria-labelledby="pa-en" className="grid gap-3 border-t border-line pt-4">
      <h3 id="pa-en" className="t-heading-16">
        {t('hub.fiche.enrich')}
      </h3>
      {!provider ? (
        <IntegrationsLink text={t('hub.fiche.enrichNone')} />
      ) : blocked ? (
        <p className="text-copy-14 text-ink-3">{t(`hub.fiche.reasons.${blocked}`)}</p>
      ) : (
        <>
          {providers.length > 1 ? (
            <div className="grid gap-1">
              <Label htmlFor="pa-provider">{t('hub.fiche.provider')}</Label>
              <Select value={provider.id} onValueChange={setPicked}>
                <SelectTrigger id="pa-provider" className="max-sm:h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {providers.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <p id="pa-cost" className="text-copy-14 text-ink-2">
            {t('hub.fiche.cost', { name: provider.name })}
          </p>
          <Button
            className="justify-self-start max-sm:h-11"
            aria-describedby="pa-cost"
            disabled={busy}
            onClick={() => void run()}
          >
            <Search aria-hidden strokeWidth={1.75} />
            {t('hub.fiche.costConfirm')}
          </Button>
        </>
      )}
    </section>
  );
}
