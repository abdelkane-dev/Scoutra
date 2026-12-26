'use client';
import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Plus,
  UserPlus,
  MoreHorizontal,
  ShieldCheck,
  ShieldOff,
  Download,
  KeyRound,
  Trash2,
  Lock,
} from 'lucide-react';
import {
  Avatar,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  Input,
  Label,
  Panel,
  PanelHeader,
  PanelTitle,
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
import { useFormat, useLocale, useT } from '@/lib/i18n/client';
import { authClient, authErrorCode } from '@/lib/auth-client';
import { apiSend } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import type { ApiReports } from '@/lib/api-types';
import { useApp, usePerm } from './app-provider';
import { DataTable, type Column } from './data-table';

const ROLES = ['owner', 'admin', 'manager', 'member', 'viewer', 'billing'] as const;
type Role = (typeof ROLES)[number];
function assignable(actor: Role): Role[] {
  if (actor === 'owner') return [...ROLES];
  if (actor === 'admin') return ['manager', 'member', 'viewer', 'billing'];
  return [];
}

/** Erreur d'action sensible : renvoie vers l'activation de la 2FA si nécessaire. */
function useActionError() {
  const t = useT();
  const router = useRouter();
  return (err: { code?: string; message?: string; status?: number } | null | undefined) => {
    const code = authErrorCode(err);
    if (code === 'two_factor_required') {
      toast(t('auth.errors.two_factor_required'), {
        action: {
          label: t('app.shell.twoFactorCta'),
          onClick: () => router.push('/two-factor/setup?next=/team'),
        },
      });
      return;
    }
    const key = `auth.errors.${code}` as MessageKey;
    toast(t(key) === key ? t('auth.errors.unknown') : t(key));
  };
}

/* ---------------- Équipe (membres et invitations réels) ---------------- */
type Member = {
  id: string;
  role: string;
  createdAt?: string | Date;
  user: { id: string; name: string; email: string };
};
type Invitation = {
  id: string;
  email: string;
  role: string;
  status: string;
  expiresAt: string | Date;
};

export function TeamView() {
  const t = useT();
  const fmt = useFormat();
  const params = useSearchParams();
  const app = useApp();
  const { can, needs2fa } = usePerm();
  const onError = useActionError();
  const [members, setMembers] = React.useState<Member[] | null>(null);
  const [invites, setInvites] = React.useState<Invitation[]>([]);
  const [inviteOpen, setInviteOpen] = React.useState(params.get('invite') === '1');
  const [role, setRole] = React.useState<Role>('member');
  const canInvite = can('member:invite') || needs2fa('member:invite');
  const actor = app.org.role as Role;

  const load = React.useCallback(async () => {
    const { data } = await authClient.organization.getFullOrganization();
    const d = data as unknown as { members?: Member[]; invitations?: Invitation[] } | null;
    setMembers(d?.members ?? []);
    setInvites((d?.invitations ?? []).filter((i) => i.status === 'pending'));
  }, []);
  React.useEffect(() => {
    void load();
  }, [load]);

  const date = (d: string | Date) =>
    new Date(d).toLocaleDateString(fmt.tag, { day: 'numeric', month: 'short' });
  const report = useApi<ApiReports>(can('report:read_team') ? '/api/reports?range=30d' : null);
  const statsOf = (userId: string) => report.data?.members?.find((m) => m.userId === userId);

  return (
    <Tabs defaultValue="members" className="grid min-w-0 gap-4 [&>*]:min-w-0">
      <div className="flex flex-wrap items-center gap-3">
        <TabsList className="border-0">
          <TabsTrigger value="members">
            {t('insight.team.tabMembers')}{' '}
            <span className="text-label-12 text-ink-3 tnum">{members?.length ?? ''}</span>
          </TabsTrigger>
          <TabsTrigger value="invites">
            {t('insight.team.tabInvites')}{' '}
            <span className="text-label-12 text-ink-3 tnum">{invites.length}</span>
          </TabsTrigger>
          <TabsTrigger value="goals">{t('insight.team.tabGoals')}</TabsTrigger>
          <TabsTrigger value="roles">{t('insight.team.tabRoles')}</TabsTrigger>
        </TabsList>
        <span className="flex-1" />
        {canInvite ? (
          <Button variant="primary" onClick={() => setInviteOpen(true)}>
            <UserPlus aria-hidden strokeWidth={1.75} />
            {t('insight.team.invite')}
            {needs2fa('member:invite') ? (
              <Lock
                className="opacity-70"
                aria-label={t('app.common.needs2fa')}
                strokeWidth={1.75}
              />
            ) : null}
          </Button>
        ) : null}
      </div>
      <TabsContent value="members" className="grid gap-2">
        <Panel className="overflow-hidden">
          {members === null ? (
            <SkeletonRows rows={4} />
          ) : (
            <table className="w-full text-copy-14">
              <caption className="sr-only">{t('insight.team.tabMembers')}</caption>
              <thead className="bg-sunken text-left text-label-13 text-ink-3">
                <tr className="h-9">
                  <th scope="col" className="pl-4 font-medium">
                    {t('insight.team.colMember')}
                  </th>
                  <th scope="col" className="px-3 font-medium">
                    {t('insight.team.colRole')}
                  </th>
                  <th scope="col" className="px-3 font-medium max-sm:hidden">
                    {t('insight.team.colProspects')}
                  </th>
                  <th scope="col" className="w-12 pr-4">
                    <span className="sr-only">{t('app.common.more')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => {
                  const self = m.user.id === app.user.id;
                  const manageable =
                    !self &&
                    assignable(actor).includes(m.role as Role) &&
                    (actor === 'owner' || m.role !== 'owner');
                  return (
                    <tr key={m.id} className="h-14 border-t border-line">
                      <th scope="row" className="pl-4 text-left font-normal">
                        <span className="flex items-center gap-2.5">
                          <Avatar name={m.user.name} />
                          <span className="min-w-0">
                            <b className="block truncate font-semibold">
                              {m.user.name}
                              {self ? (
                                <span className="ml-1.5 font-normal text-ink-3">
                                  ({t('insight.team.you')})
                                </span>
                              ) : null}
                            </b>
                            <span className="block truncate text-label-12 font-normal text-ink-3">
                              {m.user.email}
                            </span>
                          </span>
                        </span>
                      </th>
                      <td className="px-3">
                        <Badge tone={m.role === 'owner' ? 'ink' : 'neutral'}>
                          {t(`app.roles.${m.role as Role}`)}
                        </Badge>
                      </td>
                      <td className="px-3 text-ink-2 tnum max-sm:hidden">
                        {statsOf(m.user.id)?.prospects ?? '—'}
                      </td>
                      <td className="pr-4 text-right">
                        {manageable &&
                        (can('member:change_role') ||
                          can('member:remove') ||
                          needs2fa('member:remove')) ? (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                aria-label={`${t('app.common.more')} : ${m.user.name}`}
                              >
                                <MoreHorizontal aria-hidden strokeWidth={1.75} />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuLabel>{t('insight.team.changeRole')}</DropdownMenuLabel>
                              {assignable(actor).map((r) => (
                                <DropdownMenuItem
                                  key={r}
                                  disabled={r === m.role}
                                  onSelect={async () => {
                                    const { error } =
                                      await authClient.organization.updateMemberRole({
                                        memberId: m.id,
                                        role: r,
                                      });
                                    if (error) return onError(error);
                                    toast(t('insight.team.roleChanged'));
                                    void load();
                                  }}
                                >
                                  {t(`app.roles.${r}`)}
                                </DropdownMenuItem>
                              ))}
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                destructive
                                onSelect={async () => {
                                  const { error } = await authClient.organization.removeMember({
                                    memberIdOrEmail: m.id,
                                  });
                                  if (error) return onError(error);
                                  toast(t('insight.team.removed'));
                                  void load();
                                }}
                              >
                                <Trash2 strokeWidth={1.75} aria-hidden />
                                {t('insight.team.remove')}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Panel>
        <p className="text-label-12 font-normal text-ink-3">{t('insight.team.realData')}</p>
      </TabsContent>
      <TabsContent value="invites">
        <Panel>
          {invites.length === 0 ? (
            <EmptyState
              art="team"
              title={t('insight.team.noInvites')}
              action={
                canInvite ? (
                  <Button onClick={() => setInviteOpen(true)}>
                    <Plus aria-hidden strokeWidth={1.75} />
                    {t('insight.team.invite')}
                  </Button>
                ) : null
              }
            />
          ) : (
            <ul className="divide-y divide-line">
              {invites.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span className="min-w-0 flex-1 truncate text-label-14">{i.email}</span>
                  <Badge>{t(`app.roles.${i.role as Role}`)}</Badge>
                  <span className="text-label-12 font-normal text-ink-3">
                    {t('insight.team.expires', { date: date(i.expiresAt) })}
                  </span>
                  {can('member:invite') ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        const { error } = await authClient.organization.cancelInvitation({
                          invitationId: i.id,
                        });
                        if (error) return onError(error);
                        toast(t('insight.team.cancelled'));
                        void load();
                      }}
                    >
                      {t('insight.team.cancel')}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </TabsContent>
      <TabsContent value="goals" className="grid gap-2">
        <Panel className="overflow-x-auto">
          {!report.data?.members?.length ? (
            <EmptyState art="chart" title={t('crm.empty.reports')} />
          ) : (
            <table className="w-full text-copy-14">
              <thead className="bg-sunken text-left text-label-13 text-ink-3">
                <tr className="h-9">
                  <th scope="col" className="pl-4 font-medium">
                    {t('insight.team.colMember')}
                  </th>
                  <th scope="col" className="px-3 text-right font-medium">
                    {t('insight.analytics.colProspects')}
                  </th>
                  <th scope="col" className="px-3 text-right font-medium">
                    {t('insight.team.goalMeetings')}
                  </th>
                  <th scope="col" className="pr-4 text-right font-medium">
                    {t('insight.team.goalWon')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.data.members.map((m) => (
                  <tr key={m.userId} className="h-12 border-t border-line">
                    <th scope="row" className="pl-4 text-left font-medium">
                      <span className="inline-flex items-center gap-2">
                        <Avatar name={m.name} size="sm" />
                        {m.name}
                      </span>
                    </th>
                    <td className="px-3 text-right tnum">{m.prospects}</td>
                    <td className="px-3 text-right tnum">{m.meetings}</td>
                    <td className="pr-4 text-right tnum">{m.won}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
        <p className="text-label-12 font-normal text-ink-3">{t('crm.noGoals')}</p>
      </TabsContent>
      <TabsContent value="roles" className="grid gap-3">
        <p className="text-copy-14 text-ink-2">{t('insight.team.rolesLede')}</p>
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
          {ROLES.map((r) => (
            <li key={r} className="grid gap-1 px-4 py-3 sm:grid-cols-[180px_minmax(0,1fr)]">
              <b className="text-label-14 font-semibold">{t(`app.roles.${r}`)}</b>
              <span className="text-copy-14 text-ink-2">{t(`app.roleHints.${r}`)}</span>
            </li>
          ))}
        </ul>
      </TabsContent>
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent closeLabel={t('app.common.close')}>
          <DialogHeader>
            <DialogTitle>{t('insight.team.inviteTitle')}</DialogTitle>
            <DialogDescription>{t('insight.team.inviteLede')}</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const email = String(new FormData(e.currentTarget).get('email') ?? '').trim();
              const { error } = await authClient.organization.inviteMember({
                email,
                role,
              });
              if (error) return onError(error);
              setInviteOpen(false);
              toast(t('insight.team.sent'));
              void load();
            }}
          >
            <Field id="inv-email" label={t('insight.team.email')}>
              <Input name="email" type="email" required autoComplete="off" />
            </Field>
            <div className="grid gap-1.5">
              <Label htmlFor="inv-role">{t('insight.team.role')}</Label>
              <Select value={role} onValueChange={(v) => setRole(v as Role)}>
                <SelectTrigger id="inv-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(assignable(actor).length ? assignable(actor) : (['member'] as Role[])).map(
                    (r) => (
                      <SelectItem key={r} value={r}>
                        {t(`app.roles.${r}`)}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
              <p className="text-label-12 font-normal text-ink-3">{t(`app.roleHints.${role}`)}</p>
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setInviteOpen(false)}>
                {t('app.common.cancel')}
              </Button>
              <Button type="submit" variant="primary">
                {t('insight.team.send')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Tabs>
  );
}

/* ---------------- Intégrations : sources, IA, clés des fournisseurs ---------------- */
interface Integration {
  code: string;
  name: string | { fr: string; en: string };
  role: string;
  status: 'ready' | 'missing_key' | 'not_configured';
  requiresKey: string | boolean | null;
  legalStatus: string;
  costTier: string;
  countries: string[] | string;
  dataLicense: string | null;
  legalNotes: string | null;
}
interface ApiKey {
  id: string;
  provider: string;
  label: string;
  last4: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}
export function IntegrationsView() {
  const t = useT();
  const locale = useLocale();
  const fmt = useFormat();
  const { can, needs2fa } = usePerm();
  const onError = useActionError();
  const integ = useApi<{
    items: Integration[];
    ai: { provider: string | null; available: boolean };
  }>('/api/integrations');
  const keys = useApi<{ items: ApiKey[]; providers: string[] }>(
    can('apikey:manage') ? '/api/api-keys' : null,
  );
  const [open, setOpen] = React.useState(false);
  const [provider, setProvider] = React.useState('serper');
  const tone = { ready: 'ok', missing_key: 'warn', not_configured: 'none' } as const;
  return (
    <div className="grid gap-4">
      <Panel aria-labelledby="h-ai">
        <PanelHeader>
          <PanelTitle id="h-ai">{t('crm.ai')}</PanelTitle>
        </PanelHeader>
        <p className="px-4 py-3 text-copy-14">
          {integ.data ? (
            integ.data.ai.available ? (
              <Status tone="ok">
                {t('crm.aiOn', { provider: integ.data.ai.provider ?? '—' })}
              </Status>
            ) : (
              <Status tone="warn" className="whitespace-normal">
                {t('crm.aiOff')}
              </Status>
            )
          ) : (
            '…'
          )}
        </p>
      </Panel>
      <Panel aria-labelledby="h-src">
        <PanelHeader>
          <PanelTitle id="h-src">{t('crm.sources')}</PanelTitle>
        </PanelHeader>
        {integ.loading ? (
          <SkeletonRows rows={5} />
        ) : (
          <ul className="divide-y divide-line">
            {(integ.data?.items ?? []).map((i) => (
              <li
                key={i.code}
                className="grid gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_140px_auto]"
              >
                <div className="min-w-0">
                  <p className="truncate text-label-14 font-semibold">
                    {typeof i.name === 'string' ? i.name : i.name[locale]}{' '}
                    <code className="ml-1 text-label-12 font-normal text-ink-3">{i.code}</code>
                  </p>
                  <p className="truncate text-label-12 font-normal text-ink-3">
                    {[
                      i.role,
                      i.dataLicense,
                      Array.isArray(i.countries)
                        ? i.countries.join(', ')
                        : i.countries === 'WORLD'
                          ? t('app.common.world')
                          : i.countries,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                </div>
                <Badge tone="outline">{i.costTier}</Badge>
                <Status tone={tone[i.status]}>{t(`crm.srcStatus.${i.status}`)}</Status>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {can('apikey:manage') || needs2fa('apikey:manage') ? (
        <Panel aria-labelledby="h-keys">
          <PanelHeader>
            <div className="min-w-0 flex-1">
              <PanelTitle id="h-keys">{t('crm.providers')}</PanelTitle>
              <p className="text-label-12 font-normal text-ink-3">{t('crm.providersLede')}</p>
            </div>
            <Button
              size="sm"
              onClick={() =>
                can('apikey:manage') ? setOpen(true) : onError({ message: 'two_factor_required' })
              }
            >
              <KeyRound aria-hidden strokeWidth={1.75} />
              {t('insight.integrations.newKey')}
            </Button>
          </PanelHeader>
          {!keys.data?.items.length ? (
            <p className="px-4 py-4 text-copy-14 text-ink-3">{t('insight.integrations.notSet')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-copy-14">
                <thead className="bg-sunken text-left text-label-13 text-ink-3">
                  <tr className="h-9">
                    <th scope="col" className="pl-4 font-medium">
                      {t('crm.provider')}
                    </th>
                    <th scope="col" className="px-3 font-medium">
                      {t('crm.label')}
                    </th>
                    <th scope="col" className="px-3 font-medium">
                      {t('crm.key')}
                    </th>
                    <th scope="col" className="px-3 font-medium max-sm:hidden">
                      {t('insight.integrations.colUsed')}
                    </th>
                    <th scope="col" className="pr-4">
                      <span className="sr-only">{t('app.common.more')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {keys.data.items.map((k) => (
                    <tr key={k.id} className="h-11 border-t border-line">
                      <th scope="row" className="pl-4 text-left font-medium">
                        <code className="text-label-13">{k.provider}</code>
                      </th>
                      <td className="px-3">{k.label}</td>
                      <td className="px-3">
                        <code className="text-label-13 text-ink-2 tnum">••••••••{k.last4}</code>
                      </td>
                      <td className="px-3 text-ink-3 max-sm:hidden">
                        {k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleDateString(fmt.tag) : '—'}
                      </td>
                      <td className="pr-4 text-right">
                        {k.revokedAt ? (
                          <Badge>{t('crm.revoked')}</Badge>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={async () => {
                              const r = await apiSend(`/api/api-keys/${k.id}`, 'DELETE');
                              if (r.error) return onError(r.error);
                              toast(t('insight.integrations.revoked'));
                              keys.reload();
                            }}
                          >
                            {t('insight.integrations.revoke')}
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      ) : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={t('app.common.close')}>
          <DialogHeader>
            <DialogTitle>{t('insight.integrations.newKey')}</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4"
            autoComplete="off"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const r = await apiSend('/api/api-keys', 'POST', {
                provider,
                label: String(f.get('label')),
                key: String(f.get('key')),
              });
              (e.target as HTMLFormElement).reset();
              if (r.error) return onError(r.error);
              setOpen(false);
              toast(t('crm.keyAdded'));
              keys.reload();
              integ.reload();
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor="kp">{t('crm.provider')}</Label>
              <Select value={provider} onValueChange={setProvider}>
                <SelectTrigger id="kp">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(
                    keys.data?.providers ?? [
                      'serper',
                      'brave',
                      'tavily',
                      'google_places',
                      'companies_house',
                    ]
                  ).map((p) => (
                    <SelectItem key={p} value={p}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Field id="kl" label={t('crm.label')}>
              <Input name="label" required maxLength={60} />
            </Field>
            <Field id="kk" label={t('crm.key')}>
              <Input
                name="key"
                type="password"
                required
                autoComplete="new-password"
                spellCheck={false}
              />
            </Field>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {t('app.common.cancel')}
              </Button>
              <Button type="submit" variant="primary">
                {t('app.common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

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
  return (
    <Tabs defaultValue="suppressions" className="grid min-w-0 gap-4 [&>*]:min-w-0">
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
