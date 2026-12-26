'use client';
import * as React from 'react';
import { Plus, Lock } from 'lucide-react';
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
  Label,
  Panel,
  Segmented,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SkeletonRows,
  Status,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  cn,
  toast,
} from '@scoutra/ui';
import type { MessageKey } from '@scoutra/i18n';
import { useFormat, useT } from '@/lib/i18n/client';
import { apiSend } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import { useApp, usePerm } from '../app-provider';
import { DataTable } from '../data-table';
import { useActionError } from './shared';

/* ---------------- Conformité ---------------- */
interface Supp {
  id: string;
  kind: 'email' | 'phone' | 'domain';
  hint: string;
  reason: string | null;
  note: string | null;
  by: string;
  at: string;
}
interface Req {
  id: string;
  type: 'erasure' | 'opposition' | 'access' | 'rectification';
  requester: string;
  status: string;
  receivedAt: string;
  dueAt: string;
  daysLeft: number;
  completedAt: string | null;
}
interface AuditRow {
  id: string;
  at: string;
  actorType: string;
  actor: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
}
interface Rules {
  country: string;
  covered: boolean;
  business: { channel: string; outcome: string; reasons: string[] }[];
  individual: { channel: string; outcome: string; reasons: string[] }[];
  disclaimer: string;
}

export function ComplianceView() {
  const t = useT();
  const fmt = useFormat();
  const { org } = useApp();
  const { can } = usePerm();
  const onError = useActionError();
  const manage = can('compliance:manage');
  const supp = useApi<{ items: Supp[] }>('/api/compliance/suppressions');
  const reqs = useApi<{ items: Req[] }>('/api/compliance/requests');
  const audit = useApi<{ items: AuditRow[] }>(
    can('audit:read') ? '/api/compliance/audit?limit=100' : null,
  );
  const [country, setCountry] = React.useState(org.countryCode);
  const rules = useApi<Rules>(`/api/compliance/rules?country=${country}`);
  const [addOpen, setAddOpen] = React.useState(false);
  const [reqOpen, setReqOpen] = React.useState(false);
  const [kind, setKind] = React.useState<'email' | 'phone' | 'domain'>('email');
  const [reqType, setReqType] = React.useState<Req['type']>('erasure');
  const [formErr, setFormErr] = React.useState<string | null>(null);
  const kinds = (manage ? ['email', 'phone', 'domain'] : ['email', 'phone']) as (
    'email' | 'phone' | 'domain'
  )[];
  const ruleTable = (rows: Rules['business'], title: string) => (
    <section className="overflow-hidden rounded-lg border border-line bg-surface">
      <h3 className="border-b border-line px-4 py-2.5 text-label-14 font-semibold">{title}</h3>
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li
            key={r.channel}
            className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-copy-14"
          >
            <span className="w-40">
              {t(`app.channels.${r.channel}` as MessageKey) !== `app.channels.${r.channel}`
                ? t(`app.channels.${r.channel}` as MessageKey)
                : r.channel}
            </span>
            <Status tone={r.outcome === 'allow' ? 'ok' : r.outcome === 'deny' ? 'bad' : 'warn'}>
              {t(`crm.outcome.${r.outcome}` as MessageKey)}
            </Status>
          </li>
        ))}
      </ul>
    </section>
  );
  const openReqs = (reqs.data?.items ?? [])
    .filter((r) => !r.completedAt)
    .sort((a, b) => a.daysLeft - b.daysLeft);
  return (
    <Tabs defaultValue="suppressions" className="grid min-w-0 gap-4 [&>*]:min-w-0">
      {/* Tableau de bord : chiffres clés et frise des échéances légales */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <section
          aria-label={t('ui.compliance.summary')}
          className="grid grid-cols-3 overflow-hidden rounded-xl border border-line bg-line [gap:1px]"
        >
          {[
            [
              t('ui.compliance.suppressions'),
              supp.loading ? '…' : (supp.data?.items.length ?? '—'),
            ],
            [t('ui.compliance.openRequests'), reqs.loading ? '…' : openReqs.length],
            [
              t('ui.compliance.auditEvents'),
              audit.loading ? '…' : (audit.data?.items.length ?? '—'),
            ],
          ].map(([label, v]) => (
            <div key={label as string} className="grid content-between gap-3 bg-surface px-5 py-4">
              <p className="text-label-13 font-normal text-ink-2">{label}</p>
              <p className="t-figure">{v}</p>
            </div>
          ))}
        </section>
        <section
          aria-labelledby="h-deadlines"
          className="rounded-xl border border-line bg-surface p-5"
        >
          <h2 id="h-deadlines" className="t-heading-16">
            {t('ui.compliance.deadlines')}
          </h2>
          {openReqs.length === 0 ? (
            <p className="mt-2 flex items-center gap-2 text-copy-14 text-ink-2">
              <Status tone="ok">{t('ui.compliance.noDeadline')}</Status>
            </p>
          ) : (
            <ol className="relative mt-4 grid gap-2.5 pl-7">
              <span
                aria-hidden
                className="absolute bottom-2 left-[7px] top-2 w-0 border-l border-dashed border-line-strong"
              />
              {openReqs.slice(0, 4).map((r) => (
                <li
                  key={r.id}
                  className="relative flex flex-wrap items-center gap-x-3 gap-y-1 text-label-13"
                >
                  <span
                    aria-hidden
                    className={cn(
                      'absolute -left-7 top-1 size-[15px] rounded-full border-2 bg-surface',
                      r.daysLeft <= 3
                        ? 'border-bad'
                        : r.daysLeft <= 10
                          ? 'border-warn'
                          : 'border-line-strong',
                    )}
                  />
                  <b className="font-semibold">{t(`crm.reqTypes.${r.type}`)}</b>
                  <span className="min-w-0 truncate text-ink-2">{r.requester}</span>
                  <span
                    className={cn(
                      'ml-auto tnum',
                      r.daysLeft <= 3 ? 'text-bad' : r.daysLeft <= 10 ? 'text-warn' : 'text-ink-3',
                    )}
                  >
                    {t('ui.compliance.daysLeft', { n: r.daysLeft })}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <TabsList className="border-0">
          <TabsTrigger value="suppressions">{t('insight.compliance.tabSuppressions')}</TabsTrigger>
          <TabsTrigger value="erasure">
            {t('insight.compliance.tabErasure')}{' '}
            <span className="text-label-12 text-ink-3 tnum">
              {reqs.data?.items.filter((d) => d.status === 'open').length ?? ''}
            </span>
          </TabsTrigger>
          <TabsTrigger value="audit">{t('insight.compliance.tabAudit')}</TabsTrigger>
          <TabsTrigger value="rules">{t('insight.compliance.tabRules')}</TabsTrigger>
        </TabsList>
        <span className="flex-1" />
        {can('prospect:write') ? (
          <Button
            onClick={() => {
              setFormErr(null);
              setAddOpen(true);
            }}
          >
            <Plus aria-hidden strokeWidth={1.75} />
            {t('insight.compliance.add')}
          </Button>
        ) : null}
        {can('prospect:write') ? (
          <Button onClick={() => setReqOpen(true)}>
            <Plus aria-hidden strokeWidth={1.75} />
            {t('crm.newRequest')}
          </Button>
        ) : null}
      </div>
      <TabsContent value="suppressions">
        {supp.loading ? (
          <Panel>
            <SkeletonRows rows={4} />
          </Panel>
        ) : !supp.data?.items.length ? (
          <Panel>
            <EmptyState art="shield" title={t('crm.empty.suppressions')} />
          </Panel>
        ) : (
          <DataTable
            rows={supp.data.items}
            getId={(s) => s.id}
            getLabel={(s) => s.hint}
            searchText={(s) => s.hint}
            caption={t('insight.compliance.tabSuppressions')}
            columns={[
              {
                id: 'v',
                header: t('insight.compliance.colValue'),
                primary: true,
                cell: (s) => <code className="text-label-13">{s.hint}</code>,
              },
              {
                id: 'kind',
                header: t('insight.compliance.colType'),
                cell: (s) => <Badge>{t(`crm.supp.${s.kind}`)}</Badge>,
              },
              {
                id: 'reason',
                header: t('insight.compliance.colReason'),
                cell: (s) => (
                  <span className="text-ink-2">
                    {s.reason ? t(`crm.supp.${s.reason}` as MessageKey) : '—'}
                  </span>
                ),
                mobileHidden: true,
              },
              {
                id: 'by',
                header: t('insight.compliance.colBy'),
                cell: (s) => <span className="text-ink-2">{s.by}</span>,
                mobileHidden: true,
              },
              {
                id: 'at',
                header: t('insight.compliance.colWhen'),
                sortValue: (s) => s.at,
                cell: (s) => (
                  <span className="text-ink-3">{new Date(s.at).toLocaleDateString(fmt.tag)}</span>
                ),
                mobileHidden: true,
              },
              {
                id: 'act',
                header: '',
                cell: (s) =>
                  manage ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        const r = await apiSend(`/api/compliance/suppressions/${s.id}`, 'DELETE');
                        if (r.error) return onError(r.error);
                        toast(t('crm.removed'));
                        supp.reload();
                      }}
                    >
                      {t('crm.removeSuppression')}
                    </Button>
                  ) : null,
              },
            ]}
          />
        )}
      </TabsContent>
      <TabsContent value="erasure">
        {reqs.loading ? (
          <Panel>
            <SkeletonRows rows={3} />
          </Panel>
        ) : !reqs.data?.items.length ? (
          <Panel>
            <EmptyState art="shield" title={t('crm.empty.requests')} />
          </Panel>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
            {reqs.data.items.map((d) => (
              <li
                key={d.id}
                className="grid items-center gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[120px_minmax(0,1fr)_200px_140px_auto]"
              >
                <Badge tone="outline">{t(`crm.reqTypes.${d.type}`)}</Badge>
                <code className="truncate text-label-13">{d.requester}</code>
                <span
                  className={cn(
                    'text-label-13 tnum',
                    d.status === 'open' && d.daysLeft < 10 ? 'text-warn' : 'text-ink-2',
                  )}
                >
                  {new Date(d.dueAt).toLocaleDateString(fmt.tag)}
                  {d.status === 'open'
                    ? `, ${t('insight.compliance.daysLeft', { n: d.daysLeft })}`
                    : ''}
                </span>
                <Status
                  tone={d.status === 'completed' ? 'ok' : d.status === 'open' ? 'warn' : 'none'}
                >
                  {t(`crm.reqStatus.${d.status}` as MessageKey)}
                </Status>
                {manage && d.status === 'open' ? (
                  <Button
                    size="sm"
                    onClick={async () => {
                      const r = await apiSend(
                        `/api/compliance/requests/${d.id}/process`,
                        'POST',
                        {},
                      );
                      if (r.error) return onError(r.error);
                      toast(t('insight.compliance.processed'));
                      reqs.reload();
                      supp.reload();
                    }}
                  >
                    {t('insight.compliance.process')}
                  </Button>
                ) : (
                  <span />
                )}
              </li>
            ))}
          </ul>
        )}
      </TabsContent>
      <TabsContent value="audit">
        {!can('audit:read') ? (
          <Panel>
            <EmptyState
              icon={<Lock strokeWidth={1.75} aria-hidden />}
              title={t('insight.compliance.auditLocked')}
            />
          </Panel>
        ) : audit.error ? (
          <Panel>
            <EmptyState title={audit.error.message || t('crm.loadError')} />
          </Panel>
        ) : !audit.data?.items.length ? (
          <Panel>
            <EmptyState art="shield" title={t('crm.empty.audit')} />
          </Panel>
        ) : (
          <DataTable
            rows={audit.data.items}
            getId={(l) => l.id}
            getLabel={(l) => l.action}
            searchText={(l) => `${l.actor} ${l.action}`}
            caption={t('insight.compliance.tabAudit')}
            columns={[
              {
                id: 'at',
                header: t('insight.compliance.colWhen'),
                primary: true,
                sortValue: (l) => l.at,
                cell: (l) => (
                  <span className="text-ink-2 tnum">
                    {new Date(l.at).toLocaleString(fmt.tag, {
                      dateStyle: 'short',
                      timeStyle: 'medium',
                    })}
                  </span>
                ),
              },
              { id: 'actor', header: t('insight.compliance.colActor'), cell: (l) => l.actor },
              {
                id: 'action',
                header: t('insight.compliance.colAction'),
                cell: (l) => <code className="text-label-12">{l.action}</code>,
              },
              {
                id: 'target',
                header: t('insight.compliance.colTarget'),
                cell: (l) => <span className="text-ink-3">{l.targetType ?? '—'}</span>,
                mobileHidden: true,
              },
            ]}
          />
        )}
      </TabsContent>
      <TabsContent value="rules" className="grid gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-copy-14 text-ink-2">{t('insight.compliance.rulesLede')}</p>
          <span className="flex-1" />
          <Label htmlFor="rc">{t('crm.country')}</Label>
          <select
            id="rc"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            className="h-9 rounded-sm border border-line-strong bg-surface px-2 text-copy-14"
          >
            {[
              ...new Set([
                org.countryCode,
                'FR',
                'DE',
                'ES',
                'GB',
                'US',
                'CA',
                'BR',
                'IN',
                'AU',
                'SG',
                'MA',
                'SN',
                'NG',
                'ZA',
                'JP',
              ]),
            ].map((c) => (
              <option key={c} value={c}>
                {fmt.country(c)} ({c})
              </option>
            ))}
          </select>
        </div>
        {rules.loading ? (
          <Panel>
            <SkeletonRows rows={4} />
          </Panel>
        ) : rules.data ? (
          <>
            {!rules.data.covered ? (
              <p className="rounded-md bg-warn-soft px-3 py-2 text-copy-14 text-warn">
                {t('crm.notCovered')}
              </p>
            ) : null}
            <div className="grid gap-4 lg:grid-cols-2">
              {ruleTable(rules.data.business, t('crm.business'))}
              {ruleTable(rules.data.individual, t('crm.individual'))}
            </div>
            <p className="text-label-12 font-normal text-ink-3">{rules.data.disclaimer}</p>
          </>
        ) : null}
      </TabsContent>
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent closeLabel={t('app.common.close')}>
          <DialogHeader>
            <DialogTitle>{t('insight.compliance.add')}</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const r = await apiSend('/api/compliance/suppressions', 'POST', {
                kind,
                value: String(f.get('value')).trim(),
                reason: 'opt_out',
                note: String(f.get('note') || '') || undefined,
              });
              if (r.error) {
                if (
                  r.error.code === 'webmail_domain' ||
                  r.error.message === 'webmail_domain' ||
                  (r.error.status === 400 && kind === 'domain')
                )
                  return setFormErr(t('crm.suppErrors.webmail_domain'));
                if (r.error.status === 403 && r.error.code !== 'two_factor_required')
                  return setFormErr(t('crm.suppErrors.forbidden'));
                return onError(r.error);
              }
              setAddOpen(false);
              toast(t('insight.compliance.added'));
              supp.reload();
            }}
          >
            {formErr ? (
              <p role="alert" className="rounded-md bg-bad-soft px-3 py-2 text-copy-14 text-bad">
                {formErr}
              </p>
            ) : null}
            <div className="grid gap-1.5">
              <span className="text-label-13">{t('crm.contactKind')}</span>
              <Segmented
                label={t('crm.contactKind')}
                value={kind}
                onChange={(v) => {
                  setKind(v);
                  setFormErr(null);
                }}
                options={kinds.map((k) => ({ value: k, label: t(`crm.supp.${k}`) }))}
              />
            </div>
            <Field id="sv" label={t('crm.value')}>
              <Input name="value" required maxLength={254} autoComplete="off" />
            </Field>
            <Field id="sn" label={t('insight.compliance.colReason')}>
              <Input name="note" maxLength={200} />
            </Field>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setAddOpen(false)}>
                {t('app.common.cancel')}
              </Button>
              <Button type="submit" variant="primary">
                {t('app.common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={reqOpen} onOpenChange={setReqOpen}>
        <DialogContent closeLabel={t('app.common.close')}>
          <DialogHeader>
            <DialogTitle>{t('crm.newRequest')}</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const r = await apiSend('/api/compliance/requests', 'POST', {
                type: reqType,
                kind: String(f.get('kind')),
                value: String(f.get('value')).trim(),
              });
              if (r.error) return onError(r.error);
              setReqOpen(false);
              toast(t('crm.requestCreated'));
              reqs.reload();
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor="rt">{t('crm.requestType')}</Label>
              <Select value={reqType} onValueChange={(v) => setReqType(v as Req['type'])}>
                <SelectTrigger id="rt">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(['erasure', 'opposition', 'access', 'rectification'] as const).map((k) => (
                    <SelectItem key={k} value={k}>
                      {t(`crm.reqTypes.${k}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rk">{t('crm.contactKind')}</Label>
              <select
                id="rk"
                name="kind"
                className="h-9 rounded-sm border border-line-strong bg-surface px-2 text-copy-14"
              >
                <option value="email">{t('crm.supp.email')}</option>
                <option value="phone">{t('crm.supp.phone')}</option>
              </select>
            </div>
            <Field id="rv" label={t('crm.value')}>
              <Input name="value" required maxLength={254} autoComplete="off" />
            </Field>
            <DialogFooter>
              <Button type="submit" variant="primary">
                {t('app.common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Tabs>
  );
}
