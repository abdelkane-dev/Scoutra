'use client';
import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Lock, ShieldCheck, ShieldAlert, CreditCard, Download } from 'lucide-react';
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
  Panel,
  PanelHeader,
  PanelTitle,
  Segmented,
  Status,
  cn,
  toast,
  SkeletonRows,
  EmptyState,
  Switch,
} from '@scoutra/ui';
import type { Locale, MessageKey } from '@scoutra/i18n';
import { useFormat, useLocale, useT } from '@/lib/i18n/client';
import { authClient } from '@/lib/auth-client';
import { saveOrganizationProfile } from '@/lib/onboarding';
import { setLocaleCookie } from '@/lib/locale-cookie';
import { CREDIT_PACKS, PLANS, ROLLOVER_SHARE, WRITING_SURCHARGE } from '@/lib/pricing';
import { useApi } from '@/lib/use-api';
import { apiSend } from '@/lib/api';
import { ThemeToggle } from '@/components/theme-toggle';
import { PlansTable } from '@/components/marketing/plans-table';
import { safeHref } from '@/lib/safe-url';
import { useAuthErrorMessage, PasswordInput } from '@/components/auth/form-bits';
import { useApp, usePerm } from './app-provider';

const NAV = [
  ['organization', '/settings/organization'],
  ['profile', '/settings/profile'],
  ['security', '/settings/security'],
  ['billing', '/settings/billing'],
  ['license', '/settings/license'],
  ['integrations', '/integrations'],
  ['developers', '/settings/developers'],
] as const;

export function SettingsNav() {
  const t = useT();
  const pathname = usePathname();
  const { visible } = usePerm();
  return (
    <nav
      aria-label={t('prefs.title')}
      className="flex gap-1 overflow-x-auto lg:sticky lg:top-4 lg:flex-col lg:self-start"
    >
      {NAV.filter(
        ([k]) =>
          (k !== 'billing' || visible(['billing:read', 'billing:manage'])) &&
          (k !== 'developers' || visible(['apikey:manage'])),
      ).map(([k, href]) => (
        <Link
          key={k}
          href={href}
          aria-current={pathname === href ? 'page' : undefined}
          className={cn(
            'flex h-8 shrink-0 items-center rounded-sm px-2.5 text-label-14 text-ink-2 hover:bg-hover hover:text-ink max-lg:h-10',
            pathname === href && 'bg-surface text-ink shadow-[inset_0_0_0_1px_var(--line)]',
          )}
        >
          {k === 'developers'
            ? t('v2.nav.settingsDevelopers')
            : k === 'integrations'
              ? t('hub.title')
              : t(`prefs.nav.${k}`)}
        </Link>
      ))}
    </nav>
  );
}

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-2 border-t border-line px-4 py-4 first:border-0 md:grid-cols-[240px_minmax(0,1fr)] md:gap-6">
      <div>
        <p className="text-label-14 font-semibold">{label}</p>
        {hint ? <p className="mt-0.5 text-label-12 font-normal text-ink-3">{hint}</p> : null}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

type Ref = { code: string; fr: string; en: string };
export function OrganizationSettings({
  accountTypes,
  sectors,
}: {
  accountTypes: Ref[];
  sectors: Ref[];
}) {
  const t = useT();
  const locale = useLocale();
  const fmt = useFormat();
  const router = useRouter();
  const app = useApp();
  const { can } = usePerm();
  const editable = can('org:profile');
  const [name, setName] = React.useState(app.org.name);
  const [type, setType] = React.useState(app.org.accountType ?? '');
  const [picked, setPicked] = React.useState<string[]>(app.org.sectors);
  const [website, setWebsite] = React.useState(app.org.website ?? '');
  const msg = useAuthErrorMessage();
  return (
    <div className="grid gap-4">
      {!editable ? (
        <p className="text-label-13 font-normal text-ink-3">{t('prefs.org.readOnly')}</p>
      ) : null}
      <Panel>
        <Row label={t('prefs.org.name')}>
          <form
            className="flex max-w-md gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const { error } = await authClient.organization.update({ data: { name } });
              if (error) return toast(msg(error));
              toast(t('prefs.org.nameSaved'));
              router.refresh();
            }}
          >
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={!can('org:update')}
              aria-label={t('prefs.org.name')}
            />
            {can('org:update') ? <Button type="submit">{t('app.common.save')}</Button> : null}
          </form>
        </Row>
        <Row label={t('prefs.org.country')} hint={t('prefs.org.countryLocked')}>
          <p className="inline-flex h-9 items-center gap-2 rounded-sm border border-line bg-sunken px-3 text-copy-14 text-ink-2">
            <Lock className="size-4 text-ink-3" strokeWidth={1.75} aria-hidden />
            {fmt.country(app.org.countryCode)} ({app.org.countryCode})
          </p>
        </Row>
      </Panel>
      <Panel>
        <PanelHeader>
          <div>
            <PanelTitle>{t('prefs.org.profile')}</PanelTitle>
            <p className="text-label-12 font-normal text-ink-3">{t('prefs.org.profileLede')}</p>
          </div>
        </PanelHeader>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const { error } = await saveOrganizationProfile({
              accountType: type,
              sectors: picked,
              website: website.trim() || null,
            });
            if (error) return toast(error.message || t('auth.errors.unknown'));
            toast(t('prefs.org.saved'));
            router.refresh();
          }}
        >
          <Row label={t('prefs.org.accountType')}>
            <div
              className="flex flex-wrap gap-1.5"
              role="radiogroup"
              aria-label={t('prefs.org.accountType')}
            >
              {accountTypes.map((a) => (
                <button
                  key={a.code}
                  type="button"
                  role="radio"
                  aria-checked={type === a.code}
                  disabled={!editable}
                  onClick={() => setType(a.code)}
                  className="h-8 rounded-sm border border-line px-2.5 text-label-13 text-ink-2 hover:border-line-strong aria-checked:border-accent-line aria-checked:bg-accent-soft aria-checked:text-ink disabled:opacity-60 max-sm:h-10"
                >
                  {a[locale]}
                </button>
              ))}
            </div>
          </Row>
          <Row
            label={t('prefs.org.sectors')}
            hint={t('auth.onboarding.sectorsCount', { n: picked.length })}
          >
            <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
              {sectors.map((s) => (
                <label
                  key={s.code}
                  className="flex min-h-8 items-center gap-2.5 text-copy-14 max-sm:min-h-10"
                >
                  <Checkbox
                    checked={picked.includes(s.code)}
                    disabled={!editable || (!picked.includes(s.code) && picked.length >= 10)}
                    onCheckedChange={(v) =>
                      setPicked((p) =>
                        v === true ? [...p, s.code] : p.filter((x) => x !== s.code),
                      )
                    }
                  />
                  {s[locale]}
                </label>
              ))}
            </div>
          </Row>
          <Row label={t('crm.website')} hint={t('crm.websiteHint')}>
            <Input
              className="max-w-md"
              type="url"
              inputMode="url"
              value={website}
              disabled={!editable}
              onChange={(e) => setWebsite(e.target.value)}
              placeholder={t('crm.websitePlaceholder')}
              aria-label={t('crm.website')}
            />
          </Row>
          {editable ? (
            <div className="flex justify-end border-t border-line px-4 py-3">
              <Button type="submit" variant="primary" disabled={!type || picked.length === 0}>
                {t('prefs.org.save')}
              </Button>
            </div>
          ) : null}
        </form>
      </Panel>
      {app.org.role === 'owner' ? (
        <Panel className="border-bad/30">
          <Row label={t('prefs.org.danger')} hint={t('prefs.org.deleteHint')}>
            <Button variant="secondary" className="text-bad" disabled={!can('org:delete')}>
              {t('prefs.org.delete')}
            </Button>
          </Row>
        </Panel>
      ) : null}
    </div>
  );
}

export function ProfileSettings() {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const app = useApp();
  const [name, setName] = React.useState(app.user.name);
  return (
    <>
      <Panel>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await authClient.updateUser({ name });
            toast(t('prefs.profile.saved'));
            router.refresh();
          }}
        >
          <Row label={t('prefs.profile.name')}>
            <Input
              className="max-w-md"
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-label={t('prefs.profile.name')}
              autoComplete="name"
            />
          </Row>
          <Row label={t('prefs.profile.email')} hint={t('prefs.profile.emailHint')}>
            <Input
              className="max-w-md"
              value={app.user.email}
              disabled
              aria-label={t('prefs.profile.email')}
            />
          </Row>
          <Row label={t('prefs.profile.language')}>
            <Segmented<Locale>
              label={t('prefs.profile.language')}
              value={locale}
              onChange={(l) => {
                setLocaleCookie(l);
                router.refresh();
              }}
              options={[
                { value: 'fr', label: 'Français' },
                { value: 'en', label: 'English' },
              ]}
            />
          </Row>
          <Row label={t('ui.prefs.theme')} hint={t('ui.prefs.themeHint')}>
            <ThemeToggle withLabel className="border border-line-strong" />
          </Row>
          <div className="flex justify-end border-t border-line px-4 py-3">
            <Button type="submit" variant="primary">
              {t('prefs.profile.save')}
            </Button>
          </div>
        </form>
      </Panel>
      <NotificationPrefs />
    </>
  );
}

interface NotifPrefs {
  email: { taskDue: boolean; reply: boolean; campaignDone: boolean };
  emailAvailable: boolean;
  emailVerified: boolean;
}

/** Notifications par email (GET/PUT /api/notifications/preferences) ; masquées sans transport configuré. */
function NotificationPrefs() {
  const t = useT();
  const prefs = useApi<NotifPrefs>('/api/notifications/preferences');
  const d = prefs.data;
  if (prefs.loading || prefs.error || !d) return null;
  const keys = ['taskDue', 'reply', 'campaignDone'] as const;
  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>{t('ui.prefs.notifTitle')}</PanelTitle>
      </PanelHeader>
      {!d.emailAvailable ? (
        <p className="px-4 py-4 text-copy-14 text-ink-2">{t('ui.prefs.notifUnavailable')}</p>
      ) : (
        <>
          {!d.emailVerified ? (
            <p className="border-b border-line bg-warn-soft px-4 py-2.5 text-label-13 text-warn">
              {t('ui.prefs.notifUnverified')}
            </p>
          ) : null}
          {keys.map((k) => (
            <Row key={k} label={t(`ui.prefs.notif.${k}`)} hint={t(`ui.prefs.notifHint.${k}`)}>
              <Switch
                checked={d.email[k]}
                aria-label={t(`ui.prefs.notif.${k}`)}
                onCheckedChange={async (v) => {
                  const next = { ...d.email, [k]: v };
                  prefs.setData({ ...d, email: next });
                  const r = await apiSend<NotifPrefs>(
                    '/api/notifications/preferences',
                    'PUT',
                    next,
                  );
                  if (r.error) {
                    prefs.setData(d);
                    return toast(r.error.message || t('auth.errors.unknown'));
                  }
                  prefs.setData(r.data);
                  toast(t('ui.prefs.notifSaved'));
                }}
              />
            </Row>
          ))}
        </>
      )}
    </Panel>
  );
}

export function SecuritySettings() {
  const t = useT();
  const router = useRouter();
  const app = useApp();
  const msg = useAuthErrorMessage();
  const [disableOpen, setDisableOpen] = React.useState(false);
  const enabled = app.user.twoFactorEnabled;
  const blocked = app.org.needsTwoFactor
    .map((a) => a.split(':')[0])
    .filter((v, i, arr) => arr.indexOf(v) === i)
    .join(', ');
  return (
    <div className="grid gap-4">
      <Panel>
        <Row
          label={t('prefs.security.twoFactor')}
          hint={
            !enabled && blocked ? t('prefs.security.requiredFor', { actions: blocked }) : undefined
          }
        >
          <div className="flex flex-wrap items-center gap-3">
            {enabled ? (
              <Status tone="ok" soft>
                {t('prefs.security.on')}
              </Status>
            ) : (
              <Status tone="warn" soft>
                {t('prefs.security.off')}
              </Status>
            )}
            {enabled ? (
              <Button size="sm" variant="ghost" onClick={() => setDisableOpen(true)}>
                {t('prefs.security.disable')}
              </Button>
            ) : (
              <Button size="sm" variant="primary" asChild>
                <Link href="/two-factor/setup?next=/settings/security">
                  <ShieldCheck aria-hidden strokeWidth={1.75} />
                  {t('prefs.security.enable')}
                </Link>
              </Button>
            )}
          </div>
        </Row>
        <Row label={t('prefs.security.password')}>
          <form
            className="grid max-w-md gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const { error } = await authClient.changePassword({
                currentPassword: String(f.get('current')),
                newPassword: String(f.get('next')),
                revokeOtherSessions: true,
              });
              if (error) return toast(msg(error));
              toast(t('prefs.security.changed'));
              (e.target as HTMLFormElement).reset();
            }}
          >
            <Field id="pw-current" label={t('prefs.security.current')}>
              <PasswordInput name="current" autoComplete="current-password" required />
            </Field>
            <Field id="pw-next" label={t('prefs.security.next')} hint={t('auth.passwordHint')}>
              <PasswordInput name="next" autoComplete="new-password" minLength={12} required />
            </Field>
            <div>
              <Button type="submit">{t('prefs.security.changePassword')}</Button>
            </div>
          </form>
        </Row>
        <Row label={t('prefs.security.sessions')} hint={t('prefs.security.sessionsLede')}>
          <Button
            size="sm"
            onClick={async () => {
              await authClient.revokeOtherSessions();
              toast(t('prefs.security.revoked'));
            }}
          >
            {t('prefs.security.revokeOthers')}
          </Button>
        </Row>
      </Panel>
      <Dialog open={disableOpen} onOpenChange={setDisableOpen}>
        <DialogContent closeLabel={t('app.common.close')}>
          <DialogHeader>
            <DialogTitle>{t('prefs.security.disableTitle')}</DialogTitle>
            <DialogDescription>{t('prefs.security.disableLede')}</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const { error } = await authClient.twoFactor.disable({
                password: String(new FormData(e.currentTarget).get('password')),
              });
              if (error) return toast(msg(error));
              setDisableOpen(false);
              toast(t('prefs.security.disabled'));
              router.refresh();
            }}
          >
            <Field id="dis-pw" label={t('auth.password')}>
              <PasswordInput name="password" autoComplete="current-password" required />
            </Field>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setDisableOpen(false)}>
                {t('app.common.cancel')}
              </Button>
              <Button type="submit" variant="danger">
                <ShieldAlert aria-hidden strokeWidth={1.75} />
                {t('prefs.security.disable')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

interface BillingOverview {
  mode: 'saas' | 'license';
  provider: string | null;
  subscription: {
    plan: string;
    status: string;
    seats: number;
    periodStart: string;
    periodEnd: string;
    renewsOn: string | null;
    portal?: boolean;
    offline?: boolean;
    endsOn?: string | null;
    ended?: boolean;
    reference?: string | null;
  } | null;
  plan: {
    code: string;
    priceUsdMonthly: number;
    monthlyCredits: number;
    seatsIncluded: number;
    extraSeatPriceUsd: number;
  } | null;
  credits: {
    balance: number;
    plan: number;
    rollover: number;
    packs: number;
    trial: number;
    nextExpiry: string | null;
  } | null;
  paymentMethod: { brand: string; last4: string; expMonth: number; expYear: number } | null;
  invoices: { id: string; date: string; amountUsd: number; status: string; url?: string }[];
  catalog?: { packs: { code: string; credits: number; priceUsd: number }[] };
}

/** Facturation réelle (GET /api/billing/overview). Sans prestataire : état vide honnête. */
const longDate = { day: 'numeric', month: 'long', year: 'numeric' } as const;

/** Paiement par carte : redirige vers la page du prestataire, ou confirme un changement. */
function useCheckout(reload: () => void) {
  const t = useT();
  const [busy, setBusy] = React.useState(false);
  const pay = async (path: string, body?: Record<string, unknown>) => {
    setBusy(true);
    const r = await apiSend<{ url?: string; changed?: boolean }>(path, 'POST', body);
    setBusy(false);
    if (r.error?.reason === 'confirm_plan_change') {
      if (window.confirm(t('prefs.billing.confirmChange')))
        await pay(path, { ...body, confirmChange: true });
      return;
    }
    if (r.error) {
      const known = ['managed_offline', 'already_active', 'no_subscription'];
      toast(
        known.includes(r.error.reason ?? '')
          ? t(`prefs.billing.refused.${r.error.reason}` as MessageKey)
          : r.error.message || t('crm.loadError'),
      );
      return;
    }
    if (r.data?.changed) {
      toast(t('prefs.billing.changeSent'));
      reload();
      return;
    }
    const url = safeHref(r.data?.url);
    if (url) window.location.assign(url);
  };
  return { busy, pay };
}

export function BillingSettings() {
  const t = useT();
  const fmt = useFormat();
  const b = useApi<BillingOverview>('/api/billing/overview');
  const app = useApp();
  const checkout = useCheckout(b.reload);
  if (b.loading)
    return (
      <Panel>
        <SkeletonRows rows={4} />
      </Panel>
    );
  if (b.error || !b.data)
    return (
      <Panel>
        <EmptyState
          art="none"
          title={t('crm.loadError')}
          action={<Button onClick={b.reload}>{t('crm.retry')}</Button>}
        />
      </Panel>
    );
  const d = b.data;
  if (d.mode === 'license') return <LicenseSettings />;
  // Sans 2FA, les boutons restent visibles : le serveur explique quoi activer.
  const canPay =
    !!d.provider && [...app.org.permissions, ...app.org.needsTwoFactor].includes('billing:manage');
  const c = d.credits;
  const parts = c
    ? (
        [
          [t('prefs.billing.granted'), c.plan, 'bg-ink'],
          [t('prefs.billing.rollover'), c.rollover, 'bg-ink-3'],
          [t('prefs.billing.packs'), c.packs, 'bg-line-strong'],
          [t('crm.trial'), c.trial, 'bg-accent'],
        ] as const
      ).filter((x) => x[1] > 0)
    : [];
  const packs =
    d.catalog?.packs ??
    CREDIT_PACKS.map((p) => ({
      code: String(p.credits),
      credits: p.credits,
      priceUsd: p.priceUsd,
    }));
  return (
    <div className="grid gap-4">
      {!d.provider ? (
        <div className="flex items-start gap-3 rounded-lg border border-dashed border-line-strong bg-surface px-4 py-3">
          <CreditCard
            className="mt-0.5 size-5 shrink-0 text-ink-3"
            strokeWidth={1.75}
            aria-hidden
          />
          <div>
            <p className="text-label-14 font-semibold">{t('crm.paymentSoon')}</p>
            <p className="text-copy-14 text-ink-2">{t('crm.paymentSoonBody')}</p>
          </div>
        </div>
      ) : null}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Panel>
          <PanelHeader>
            <div className="min-w-0 flex-1">
              <PanelTitle>{t('prefs.billing.credits')}</PanelTitle>
              <p className="text-label-12 font-normal text-ink-3">
                {t('prefs.billing.creditsLede')}
              </p>
            </div>
          </PanelHeader>
          <div className="grid gap-4 p-4">
            <p>
              <span className="block text-label-13 text-ink-3">{t('prefs.billing.left')}</span>
              <span className="text-[32px] font-semibold leading-9 tracking-[-0.03em] tnum">
                {fmt.n(c?.balance ?? 0)}
              </span>
            </p>
            {parts.length ? (
              <ul className="grid gap-1 text-label-13 sm:grid-cols-2">
                {parts.map(([l, v, cl]) => (
                  <li key={l} className="flex items-center gap-2">
                    <i className={cn('size-2 rounded-[2px]', cl)} aria-hidden />
                    <span className="text-ink-2">{l}</span>
                    <b className="ml-auto font-semibold tnum sm:ml-0">{fmt.n(v)}</b>
                  </li>
                ))}
              </ul>
            ) : null}
            {c?.nextExpiry ? (
              <p className="text-label-12 font-normal text-ink-3">
                {t('crm.nextExpiry', { date: new Date(c.nextExpiry).toLocaleDateString(fmt.tag) })}
              </p>
            ) : null}
            <p className="text-label-12 font-normal text-ink-3">
              {t('prefs.billing.rolloverRule', { pct: fmt.pct(ROLLOVER_SHARE) })}
            </p>
          </div>
          <div className="border-t border-line p-4">
            <p className="mb-2 text-label-14 font-semibold">{t('prefs.billing.buyPacks')}</p>
            <ul className="divide-y divide-line rounded-md border border-line">
              {packs.map((p) => (
                <li key={p.code} className="flex items-center gap-3 px-3 py-2.5">
                  <span className="flex-1 text-copy-14">
                    {t('prefs.billing.packLine', { credits: fmt.n(p.credits) })}
                  </span>
                  <span className="text-label-14 font-semibold tnum">{fmt.money(p.priceUsd)}</span>
                  {canPay && d.catalog ? (
                    <Button
                      size="sm"
                      disabled={checkout.busy}
                      onClick={() =>
                        checkout.pay('/api/billing/checkout', { kind: 'pack', pack: p.code })
                      }
                    >
                      {t('prefs.billing.buy')}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-label-12 font-normal text-ink-3">
              {t('prefs.billing.writingLede', {
                careful: WRITING_SURCHARGE.careful,
                premium: WRITING_SURCHARGE.premium,
              })}
            </p>
          </div>
        </Panel>
        <div className="grid content-start gap-4">
          <Panel>
            <PanelHeader>
              <PanelTitle>{t('prefs.billing.plan')}</PanelTitle>
              {d.plan ? (
                <Badge tone="ink" className="ml-auto">
                  {d.plan.code}
                </Badge>
              ) : null}
            </PanelHeader>
            <div className="grid gap-1 p-4 text-copy-14">
              {d.plan ? (
                <p className="text-[24px] font-semibold leading-8 tnum">
                  {fmt.money(d.plan.priceUsdMonthly)}
                  <span className="ml-1 text-label-13 font-normal text-ink-3">
                    {t('app.common.perMonth')}
                  </span>
                </p>
              ) : null}
              {d.subscription?.ended ? (
                <p className="text-ink-3">
                  {t('prefs.billing.ended', {
                    date: new Date(
                      d.subscription.endsOn ?? d.subscription.periodEnd,
                    ).toLocaleDateString(fmt.tag, longDate),
                  })}
                </p>
              ) : d.subscription ? (
                <>
                  {d.subscription.offline && d.subscription.endsOn ? (
                    <>
                      <p className="font-semibold">
                        {t('prefs.billing.validUntil', {
                          date: new Date(d.subscription.endsOn).toLocaleDateString(
                            fmt.tag,
                            longDate,
                          ),
                        })}
                      </p>
                      <p className="text-ink-3">
                        {t('prefs.billing.offline', { ref: d.subscription.reference ?? '—' })}
                      </p>
                    </>
                  ) : null}
                  <p className="text-ink-2">
                    {t('prefs.billing.seats', {
                      n: d.subscription.seats,
                      included: d.plan?.seatsIncluded ?? 0,
                    })}
                  </p>
                  {d.subscription.renewsOn ? (
                    <p className="text-ink-3">
                      {t('prefs.billing.renews', {
                        date: new Date(d.subscription.renewsOn).toLocaleDateString(fmt.tag, {
                          day: 'numeric',
                          month: 'long',
                        }),
                      })}
                    </p>
                  ) : null}
                </>
              ) : (
                <p className="text-ink-3">{t('crm.noSubscription')}</p>
              )}
              {d.subscription?.status === 'past_due' || d.subscription?.status === 'on_hold' ? (
                <p role="alert" className="text-label-13 text-bad">
                  {t(`prefs.billing.paymentState.${d.subscription.status}` as MessageKey)}
                </p>
              ) : null}
              {canPay && d.subscription?.portal ? (
                <Button
                  className="mt-2 justify-self-start"
                  disabled={checkout.busy}
                  onClick={() => checkout.pay('/api/billing/portal')}
                >
                  {t('prefs.billing.manage')}
                </Button>
              ) : null}
              {canPay ? (
                <div className="mt-2 grid gap-2">
                  {(['research', 'pipeline', 'api_scale', 'api_volume'] as const)
                    .filter((code) => code !== d.plan?.code)
                    .map((code) => (
                      <Button
                        key={code}
                        size="sm"
                        disabled={checkout.busy}
                        onClick={() =>
                          checkout.pay('/api/billing/checkout', { kind: 'plan', plan: code })
                        }
                      >
                        {t('prefs.billing.choose', {
                          plan: t(`ui.operator.planNames.${code}` as MessageKey),
                        })}
                      </Button>
                    ))}
                </div>
              ) : null}
            </div>
          </Panel>
          <Panel>
            <PanelHeader>
              <PanelTitle>{t('prefs.billing.payment')}</PanelTitle>
            </PanelHeader>
            <div className="grid gap-3 p-4">
              <p className="text-label-12 font-normal text-ink-3">
                {t('prefs.billing.paymentLede')}
              </p>
              {d.paymentMethod ? (
                <div className="flex items-center gap-3 rounded-md border border-line px-3 py-2.5">
                  <CreditCard className="size-5 text-ink-2" strokeWidth={1.75} aria-hidden />
                  <p className="text-label-14">
                    {d.paymentMethod.brand} •••• {d.paymentMethod.last4}{' '}
                    <span className="text-label-12 font-normal text-ink-3">
                      {String(d.paymentMethod.expMonth).padStart(2, '0')}/{d.paymentMethod.expYear}
                    </span>
                  </p>
                </div>
              ) : (
                <p className="text-copy-14 text-ink-3">
                  {t(d.provider ? 'prefs.billing.cardAtProvider' : 'crm.paymentSoon')}
                </p>
              )}
            </div>
          </Panel>
        </div>
      </div>
      <Panel>
        <PanelHeader>
          <PanelTitle>{t('prefs.billing.invoices')}</PanelTitle>
        </PanelHeader>
        {!d.invoices.length ? (
          <p className="px-4 py-4 text-copy-14 text-ink-3">{t('crm.noInvoices')}</p>
        ) : (
          <table className="w-full text-copy-14">
            <tbody>
              {d.invoices.map((i) => {
                const href = safeHref(i.url);
                return (
                  <tr key={i.id} className="h-11 border-t border-line first:border-0">
                    <th scope="row" className="pl-4 text-left font-medium tnum">
                      {i.id}
                    </th>
                    <td className="px-3 text-ink-2">
                      {new Date(i.date).toLocaleDateString(fmt.tag)}
                    </td>
                    <td className="px-3 text-right tnum">{fmt.money(i.amountUsd)}</td>
                    <td className="pr-4 text-right">
                      {href ? (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-accent-text hover:underline"
                        >
                          <Download className="inline size-4" aria-hidden strokeWidth={1.75} /> PDF
                        </a>
                      ) : (
                        i.status
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Panel>
      <section aria-labelledby="h-plans" className="grid gap-2">
        <h3 id="h-plans" className="t-heading-16">
          {t('v2.plans.billingTitle')}
        </h3>
        <p className="text-copy-14 text-ink-3">{t('v2.plans.billingLede')}</p>
        <PlansTable current={d.plan?.code ?? null} links={false} />
      </section>
    </div>
  );
}

export function LicenseSettings() {
  const t = useT();
  const fmt = useFormat();
  const app = useApp();
  const status = (
    ['valid', 'grace', 'read_only', 'invalid'].includes(app.org.license.status)
      ? app.org.license.status
      : 'valid'
  ) as 'valid';
  return (
    <Panel>
      <Row
        label={t('prefs.license.mode')}
        hint={app.mode === 'saas' ? t('prefs.license.saasLede') : t('prefs.license.offline')}
      >
        <p className="text-copy-14">
          {app.mode === 'saas' ? t('prefs.license.saas') : t('prefs.license.license')}
        </p>
      </Row>
      <Row label={t('prefs.license.status')}>
        <Status tone={status === 'valid' ? 'ok' : status === 'grace' ? 'warn' : 'bad'} soft>
          {t(`prefs.license.statuses.${status}` as MessageKey)}
        </Status>
      </Row>
      {app.mode === 'license' ? (
        <Row label={t('prefs.license.orgId')}>
          <p className="text-copy-14 [overflow-wrap:anywhere]">{app.org.id}</p>
        </Row>
      ) : null}
      <Row label={t('prefs.license.country')}>
        <p className="text-copy-14">
          {fmt.country(app.org.countryCode)} ({app.org.countryCode})
        </p>
      </Row>
      <Row
        label={t('prefs.license.users')}
        hint={t('prefs.license.price', {
          price: fmt.money(PLANS.license.priceUsdPerYear),
          users: PLANS.license.usersIncluded,
        })}
      >
        <p className="text-copy-14 tnum">
          {app.mode === 'license' ? PLANS.license.usersIncluded : '—'}
        </p>
      </Row>
      {app.org.role !== 'owner' ? (
        <p className="border-t border-line px-4 py-3 text-label-12 font-normal text-ink-3">
          {t('prefs.license.manageOnly')}
        </p>
      ) : null}
    </Panel>
  );
}
