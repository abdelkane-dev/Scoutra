'use client';
import * as React from 'react';
import { Ban, Coins, CreditCard, Play, Search } from 'lucide-react';
import {
  Badge,
  Button,
  CountryCode,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Input,
  Label,
  Panel,
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SkeletonRows,
  Status,
  Textarea,
  toast,
} from '@scoutra/ui';
import { useFormat, useT } from '@/lib/i18n/client';
import { apiSend, type ApiError } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import { PlanDialog, type OperatorSubscription } from './plan-dialog';

interface OrgRow {
  id: string;
  name: string;
  countryCode: string;
  accountType: string | null;
  plan: string | null;
  subscriptionStatus: string | null;
  members: number;
  creditsMc: number;
  used30dMc: number;
  delivered30d: number;
  costMicroUsd30d: number;
  status: 'active' | 'suspended';
  suspendedAt: string | null;
  createdAt: string;
}
interface OrgList {
  items: OrgRow[];
  total: number;
  nextOffset: number | null;
}
interface OrgDetail {
  id: string;
  name: string;
  countryCode: string;
  accountType: string | null;
  sectors: string[];
  website: string | null;
  createdAt: string;
  status: 'active' | 'suspended';
  suspendedAt: string | null;
  suspendedReason: string | null;
  subscription: OperatorSubscription | null;
  members: {
    userId: string;
    name: string;
    email: string;
    role: string;
    twoFactorEnabled: boolean;
  }[];
  credits: { origin: string; remainingMc: number; grantedMc: number; expiresAt: string }[];
  ledger: { at: string; deltaMc: number; reason: string }[];
  campaigns: Record<string, number>;
  usage30d: { kind: string; provider: string; units: number; costMicroUsd: number }[];
  audit: { at: string; action: string; actorType: string }[];
}

const mc = (v: number) => v / 1000;
const usd = (micro: number) => micro / 1_000_000;

/** Erreur de la console : la 2FA obligatoire a son propre message. */
export function OperatorError({ error }: { error: ApiError }) {
  const t = useT();
  const key =
    error.code === 'two_factor_required'
      ? 'ui.operator.err2fa'
      : error.status === 403
        ? 'ui.operator.errForbidden'
        : 'ui.operator.errGeneric';
  return (
    <Panel>
      <EmptyState art="none" title={t('ui.operator.errTitle')}>
        {t(key)}
      </EmptyState>
    </Panel>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1 bg-surface px-5 py-4">
      <p className="text-label-12 font-normal text-ink-3">{label}</p>
      <p className="t-figure">{value}</p>
    </div>
  );
}

export function OrganizationsView() {
  const t = useT();
  const fmt = useFormat();
  const [q, setQ] = React.useState('');
  const [query, setQuery] = React.useState('');
  const [offset, setOffset] = React.useState(0);
  const [open, setOpen] = React.useState<string | null>(null);
  React.useEffect(() => {
    const id = window.setTimeout(() => {
      setQuery(q.trim());
      setOffset(0);
    }, 300);
    return () => window.clearTimeout(id);
  }, [q]);
  const list = useApi<OrgList>(
    `/api/operator/organizations?limit=25&offset=${offset}${query ? `&q=${encodeURIComponent(query)}` : ''}`,
  );
  const items = list.data?.items ?? [];
  const totals = items.reduce(
    (a, o) => ({
      credits: a.credits + o.creditsMc,
      used: a.used + o.used30dMc,
      cost: a.cost + o.costMicroUsd30d,
      suspended: a.suspended + (o.status === 'suspended' ? 1 : 0),
    }),
    { credits: 0, used: 0, cost: 0, suspended: 0 },
  );

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="t-title">{t('ui.operator.orgsTitle')}</h1>
          <p className="mt-1 max-w-[70ch] text-copy-14 text-ink-3">{t('ui.operator.orgsLede')}</p>
        </div>
        <div className="relative w-full sm:w-80">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3"
            strokeWidth={1.75}
            aria-hidden
          />
          <Label htmlFor="op-q" className="sr-only">
            {t('ui.operator.searchLabel')}
          </Label>
          <Input
            id="op-q"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('ui.operator.searchLabel')}
            className="pl-9"
          />
        </div>
      </div>

      {list.error ? (
        <OperatorError error={list.error} />
      ) : (
        <>
          <section
            aria-label={t('ui.operator.summary')}
            className="grid grid-cols-2 overflow-hidden rounded-xl border border-line bg-line [gap:1px] lg:grid-cols-4"
          >
            <Stat label={t('ui.operator.statOrgs')} value={fmt.n(list.data?.total ?? 0)} />
            <Stat label={t('ui.operator.statCredits')} value={fmt.n(mc(totals.credits))} />
            <Stat label={t('ui.operator.statUsed')} value={fmt.n(mc(totals.used))} />
            <Stat
              label={t('ui.operator.statCost')}
              value={fmt.n(usd(totals.cost), { style: 'currency', currency: 'USD' })}
            />
          </section>
          <Panel className="overflow-hidden">
            {list.loading ? (
              <SkeletonRows rows={6} />
            ) : items.length === 0 ? (
              <EmptyState art="search" title={t('ui.operator.empty')}>
                {t('ui.operator.emptyBody')}
              </EmptyState>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[980px] text-left text-label-13">
                  <thead className="bg-canvas text-label-12 text-ink-3">
                    <tr>
                      <th className="px-5 py-2.5 font-normal">{t('ui.operator.colOrg')}</th>
                      <th className="px-3 py-2.5 font-normal">{t('ui.operator.colPlan')}</th>
                      <th className="px-3 py-2.5 text-right font-normal">
                        {t('ui.operator.colMembers')}
                      </th>
                      <th className="px-3 py-2.5 text-right font-normal">
                        {t('ui.operator.colCredits')}
                      </th>
                      <th className="px-3 py-2.5 text-right font-normal">
                        {t('ui.operator.colUsed')}
                      </th>
                      <th className="px-3 py-2.5 text-right font-normal">
                        {t('ui.operator.colDelivered')}
                      </th>
                      <th className="px-3 py-2.5 text-right font-normal">
                        {t('ui.operator.colCost')}
                      </th>
                      <th className="px-5 py-2.5 font-normal">{t('ui.operator.colStatus')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((o) => (
                      <tr
                        key={o.id}
                        className="cursor-pointer border-t border-line hover:bg-canvas"
                        onClick={() => setOpen(o.id)}
                      >
                        <td className="px-5 py-3">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpen(o.id);
                            }}
                            className="flex items-center gap-2 text-left font-semibold text-ink hover:underline"
                          >
                            {o.name}
                            <CountryCode code={o.countryCode} />
                          </button>
                          <span className="block text-label-12 font-normal text-ink-3">
                            {new Date(o.createdAt).toLocaleDateString(fmt.tag)}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          {o.plan ? (
                            <Badge tone="outline">
                              {o.plan} · {o.subscriptionStatus}
                            </Badge>
                          ) : (
                            <span className="text-ink-3">{t('ui.operator.noPlan')}</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right tnum">{o.members}</td>
                        <td className="px-3 py-3 text-right tnum">{fmt.n(mc(o.creditsMc))}</td>
                        <td className="px-3 py-3 text-right tnum">{fmt.n(mc(o.used30dMc))}</td>
                        <td className="px-3 py-3 text-right tnum">{fmt.n(o.delivered30d)}</td>
                        <td className="px-3 py-3 text-right tnum">
                          {fmt.n(usd(o.costMicroUsd30d), { style: 'currency', currency: 'USD' })}
                        </td>
                        <td className="px-5 py-3">
                          {o.status === 'suspended' ? (
                            <Status tone="bad">{t('ui.operator.suspended')}</Status>
                          ) : (
                            <Status tone="ok">{t('ui.operator.active')}</Status>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {list.data && (offset > 0 || list.data.nextOffset !== null) ? (
              <div className="flex items-center justify-between border-t border-line px-5 py-3">
                <Button
                  size="sm"
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - 25))}
                >
                  {t('ui.operator.prev')}
                </Button>
                <Button
                  size="sm"
                  disabled={list.data.nextOffset === null}
                  onClick={() => setOffset(list.data?.nextOffset ?? offset)}
                >
                  {t('ui.operator.next')}
                </Button>
              </div>
            ) : null}
          </Panel>
          {totals.suspended ? (
            <p className="text-label-12 font-normal text-ink-3">
              {t('ui.operator.suspendedOnPage', { n: totals.suspended })}
            </p>
          ) : null}
        </>
      )}
      <OrgSheet id={open} onClose={() => setOpen(null)} onChanged={list.reload} />
    </>
  );
}

function OrgSheet({
  id,
  onClose,
  onChanged,
}: {
  id: string | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const t = useT();
  const fmt = useFormat();
  const d = useApi<OrgDetail>(id ? `/api/operator/organizations/${id}` : null);
  const [plan, setPlan] = React.useState(false);
  const [grant, setGrant] = React.useState(false);
  const [suspend, setSuspend] = React.useState(false);
  const o = d.data;
  const refresh = () => {
    d.reload();
    onChanged();
  };
  return (
    <Sheet open={id !== null} onOpenChange={(v) => !v && onClose()}>
      <SheetContent closeLabel={t('app.common.close')} className="max-w-[600px]">
        <SheetHeader>
          <SheetTitle className="t-heading-20">{o?.name ?? '…'}</SheetTitle>
          {o ? (
            <p className="flex flex-wrap items-center gap-2 text-label-12 font-normal text-ink-3">
              <CountryCode code={o.countryCode} />
              {o.accountType ?? '—'} · {new Date(o.createdAt).toLocaleDateString(fmt.tag)}
              {o.status === 'suspended' ? (
                <Status tone="bad" soft>
                  {t('ui.operator.suspended')}
                </Status>
              ) : null}
            </p>
          ) : null}
        </SheetHeader>
        <SheetBody>
          {d.error ? (
            <OperatorError error={d.error} />
          ) : !o ? (
            <SkeletonRows rows={5} />
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" onClick={() => setPlan(true)}>
                  <CreditCard aria-hidden strokeWidth={1.75} />
                  {t('ui.operator.plan')}
                </Button>
                <Button variant="ink" onClick={() => setGrant(true)}>
                  <Coins aria-hidden strokeWidth={1.75} />
                  {t('ui.operator.grant')}
                </Button>
                <Button
                  variant={o.status === 'suspended' ? 'secondary' : 'danger'}
                  onClick={() => setSuspend(true)}
                >
                  {o.status === 'suspended' ? (
                    <Play aria-hidden strokeWidth={1.75} />
                  ) : (
                    <Ban aria-hidden strokeWidth={1.75} />
                  )}
                  {t(o.status === 'suspended' ? 'ui.operator.reactivate' : 'ui.operator.suspend')}
                </Button>
              </div>
              {o.suspendedReason ? (
                <p className="rounded-md bg-bad-soft px-3 py-2 text-label-13 text-bad">
                  {t('ui.operator.reason')} : {o.suspendedReason}
                </p>
              ) : null}
              <section className="grid gap-2">
                <h3 className="t-heading-16">{t('ui.operator.subscription')}</h3>
                <p className="text-copy-14 text-ink-2">
                  {o.subscription
                    ? `${o.subscription.plan} · ${o.subscription.status} · ${t('ui.operator.seats', { n: o.subscription.seats })}`
                    : t('ui.operator.noPlan')}
                </p>
                {o.subscription?.provider === 'manual' ? (
                  <p className="text-label-12 font-normal text-ink-3">
                    {t('ui.operator.offline')}
                    {o.subscription.reference
                      ? ` · ${t('ui.operator.reference')} ${o.subscription.reference}`
                      : ''}
                    {o.subscription.contractEnd
                      ? ` · ${t('ui.operator.endsOn', {
                          date: new Date(o.subscription.contractEnd).toLocaleDateString(fmt.tag),
                        })}`
                      : ''}
                  </p>
                ) : null}
              </section>
              <section className="grid gap-2">
                <h3 className="t-heading-16">{t('ui.operator.creditsTitle')}</h3>
                <ul className="divide-y divide-line rounded-lg border border-line text-label-13">
                  {o.credits.length === 0 ? (
                    <li className="px-4 py-3 text-ink-3">{t('ui.operator.none')}</li>
                  ) : (
                    o.credits.map((c, i) => (
                      <li key={i} className="flex justify-between gap-3 px-4 py-2.5">
                        <span className="text-ink-2">{c.origin}</span>
                        <span className="tnum">
                          {fmt.n(mc(c.remainingMc))} / {fmt.n(mc(c.grantedMc))} ·{' '}
                          {new Date(c.expiresAt).toLocaleDateString(fmt.tag)}
                        </span>
                      </li>
                    ))
                  )}
                </ul>
              </section>
              <section className="grid gap-2">
                <h3 className="t-heading-16">{t('ui.operator.membersTitle')}</h3>
                <ul className="divide-y divide-line rounded-lg border border-line text-label-13">
                  {o.members.map((m) => (
                    <li
                      key={m.userId}
                      className="flex items-center justify-between gap-3 px-4 py-2.5"
                    >
                      <span className="min-w-0">
                        <span className="block truncate">{m.name}</span>
                        <span className="block truncate text-label-12 font-normal text-ink-3">
                          {m.email}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        <Badge>{m.role}</Badge>
                        <Status tone={m.twoFactorEnabled ? 'ok' : 'warn'}>2FA</Status>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
              <section className="grid gap-2">
                <h3 className="t-heading-16">{t('ui.operator.campaignsTitle')}</h3>
                <p className="flex flex-wrap gap-1.5">
                  {Object.entries(o.campaigns).length === 0 ? (
                    <span className="text-label-13 text-ink-3">{t('ui.operator.none')}</span>
                  ) : (
                    Object.entries(o.campaigns).map(([k, n]) => (
                      <Badge key={k} tone="outline" className="tnum">
                        {k} · {n}
                      </Badge>
                    ))
                  )}
                </p>
              </section>
              <section className="grid gap-2">
                <h3 className="t-heading-16">{t('ui.operator.usageTitle')}</h3>
                <ul className="divide-y divide-line rounded-lg border border-line text-label-13">
                  {o.usage30d.length === 0 ? (
                    <li className="px-4 py-3 text-ink-3">{t('ui.operator.none')}</li>
                  ) : (
                    o.usage30d.map((u, i) => (
                      <li key={i} className="flex justify-between gap-3 px-4 py-2.5">
                        <span className="text-ink-2">
                          {u.kind} · {u.provider}
                        </span>
                        <span className="tnum">
                          {fmt.n(u.units)} ·{' '}
                          {fmt.n(usd(u.costMicroUsd), { style: 'currency', currency: 'USD' })}
                        </span>
                      </li>
                    ))
                  )}
                </ul>
              </section>
              <section className="grid gap-2">
                <h3 className="t-heading-16">{t('ui.operator.ledgerTitle')}</h3>
                <ul className="divide-y divide-line rounded-lg border border-line text-label-13">
                  {o.ledger.length === 0 ? (
                    <li className="px-4 py-3 text-ink-3">{t('ui.operator.none')}</li>
                  ) : (
                    o.ledger.map((l, i) => (
                      <li
                        key={i}
                        className="grid grid-cols-[96px_minmax(0,1fr)_auto] gap-3 px-4 py-2.5"
                      >
                        <time className="text-label-12 font-normal text-ink-3 tnum">
                          {new Date(l.at).toLocaleDateString(fmt.tag)}
                        </time>
                        <span className="truncate text-ink-2">{l.reason}</span>
                        <span className={l.deltaMc >= 0 ? 'text-ok tnum' : 'tnum'}>
                          {l.deltaMc >= 0 ? '+' : ''}
                          {fmt.n(mc(l.deltaMc))}
                        </span>
                      </li>
                    ))
                  )}
                </ul>
              </section>
            </>
          )}
        </SheetBody>
        {o ? (
          <>
            <PlanDialog
              orgId={o.id}
              subscription={o.subscription}
              open={plan}
              onOpenChange={setPlan}
              onDone={refresh}
            />
            <GrantDialog orgId={o.id} open={grant} onOpenChange={setGrant} onDone={refresh} />
            <SuspendDialog
              orgId={o.id}
              suspended={o.status === 'suspended'}
              open={suspend}
              onOpenChange={setSuspend}
              onDone={refresh}
            />
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function GrantDialog({
  orgId,
  open,
  onOpenChange,
  onDone,
}: {
  orgId: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onDone: () => void;
}) {
  const t = useT();
  const [credits, setCredits] = React.useState(100);
  const [days, setDays] = React.useState(365);
  const [reason, setReason] = React.useState('');
  const [err, setErr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  // Clé d'idempotence générée à l'ouverture : un double clic n'octroie qu'une fois.
  const requestId = React.useMemo(() => (open ? crypto.randomUUID() : ''), [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('app.common.close')}>
        <DialogHeader>
          <DialogTitle>{t('ui.operator.grant')}</DialogTitle>
          <DialogDescription>{t('ui.operator.grantLede')}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (reason.trim().length < 3) return setErr(t('ui.operator.reasonRequired'));
            setBusy(true);
            const r = await apiSend(`/api/operator/organizations/${orgId}/credits`, 'POST', {
              credits,
              reason: reason.trim(),
              requestId,
              expiresInDays: days,
            });
            setBusy(false);
            if (r.error) return setErr(r.error.message || t('ui.operator.errGeneric'));
            toast(t('ui.operator.granted'));
            onOpenChange(false);
            setReason('');
            onDone();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="g-credits">{t('ui.operator.creditsField')}</Label>
              <Input
                id="g-credits"
                type="number"
                min={1}
                max={100000}
                value={credits}
                onChange={(e) =>
                  setCredits(Math.max(1, Math.min(100000, Number(e.target.value) || 1)))
                }
                className="tnum"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="g-days">{t('ui.operator.daysField')}</Label>
              <Input
                id="g-days"
                type="number"
                min={1}
                max={730}
                value={days}
                onChange={(e) => setDays(Math.max(1, Math.min(730, Number(e.target.value) || 1)))}
                className="tnum"
              />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="g-reason">{t('ui.operator.reason')}</Label>
            <Textarea
              id="g-reason"
              value={reason}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          {err ? (
            <p role="alert" className="text-label-13 text-bad">
              {err}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="submit" variant="primary" disabled={busy}>
              {t('ui.operator.grantConfirm', { n: credits })}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SuspendDialog({
  orgId,
  suspended,
  open,
  onOpenChange,
  onDone,
}: {
  orgId: string;
  suspended: boolean;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onDone: () => void;
}) {
  const t = useT();
  const [reason, setReason] = React.useState('');
  const [err, setErr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('app.common.close')}>
        <DialogHeader>
          <DialogTitle>
            {t(suspended ? 'ui.operator.reactivate' : 'ui.operator.suspend')}
          </DialogTitle>
          <DialogDescription>
            {t(suspended ? 'ui.operator.reactivateLede' : 'ui.operator.suspendLede')}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (reason.trim().length < 3) return setErr(t('ui.operator.reasonRequired'));
            setBusy(true);
            const r = await apiSend(`/api/operator/organizations/${orgId}/suspension`, 'POST', {
              suspended: !suspended,
              reason: reason.trim(),
            });
            setBusy(false);
            if (r.error)
              return setErr(
                r.error.code === 'conflict'
                  ? t('ui.operator.errOwnOrg')
                  : r.error.message || t('ui.operator.errGeneric'),
              );
            toast(t(suspended ? 'ui.operator.reactivated' : 'ui.operator.suspendedDone'));
            onOpenChange(false);
            setReason('');
            onDone();
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="s-reason">{t('ui.operator.reason')}</Label>
            <Textarea
              id="s-reason"
              value={reason}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          {err ? (
            <p role="alert" className="text-label-13 text-bad">
              {err}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="submit" variant={suspended ? 'primary' : 'danger'} disabled={busy}>
              {t(suspended ? 'ui.operator.reactivate' : 'ui.operator.suspend')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
