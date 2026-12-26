'use client';
import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import { Plus, UserPlus, MoreHorizontal, Trash2, Lock } from 'lucide-react';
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SkeletonRows,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
  Status,
} from '@scoutra/ui';
import { useFormat, useT } from '@/lib/i18n/client';
import { authClient } from '@/lib/auth-client';
import { useApi } from '@/lib/use-api';
import type { ApiReports } from '@/lib/api-types';
import { useApp, usePerm } from '../app-provider';
import {
  type Invitation,
  type Member,
  ROLES,
  type Role,
  assignable,
  useActionError,
} from './shared';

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
      <TabsContent value="members" className="grid gap-4">
        {members === null ? (
          <Panel>
            <SkeletonRows rows={4} />
          </Panel>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {members.map((m) => {
              const self = m.user.id === app.user.id;
              const manageable =
                !self &&
                assignable(actor).includes(m.role as Role) &&
                (actor === 'owner' || m.role !== 'owner');
              const st = statsOf(m.user.id);
              return (
                <li
                  key={m.id}
                  className="grid content-between gap-5 rounded-xl border border-line bg-surface p-5"
                >
                  <div className="flex items-start gap-3">
                    <Avatar name={m.user.name} size="lg" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-label-14 font-semibold">
                        {m.user.name}
                        {self ? (
                          <span className="ml-1.5 font-normal text-ink-3">
                            ({t('insight.team.you')})
                          </span>
                        ) : null}
                      </p>
                      <p className="truncate text-label-12 font-normal text-ink-3">
                        {m.user.email}
                      </p>
                      <p className="mt-2 flex flex-wrap items-center gap-2">
                        <Badge tone={m.role === 'owner' ? 'ink' : 'neutral'}>
                          {t(`app.roles.${m.role as Role}`)}
                        </Badge>
                        {self ? (
                          <Status tone={app.user.twoFactorEnabled ? 'ok' : 'warn'}>
                            {t(app.user.twoFactorEnabled ? 'ui.team.twoFaOn' : 'ui.team.twoFaOff')}
                          </Status>
                        ) : null}
                      </p>
                    </div>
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
                                const { error } = await authClient.organization.updateMemberRole({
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
                  </div>
                  <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-line bg-line text-center">
                    {[
                      [t('home.kpi.delivered'), st?.prospects],
                      [t('home.kpi.meetings'), st?.meetings],
                      [t('home.kpi.won'), st?.won],
                    ].map(([label, v]) => (
                      <div key={label as string} className="bg-canvas px-2 py-2.5">
                        <dt className="truncate text-label-12 font-normal text-ink-3">{label}</dt>
                        <dd className="text-[17px] font-semibold tnum [font-stretch:110%]">
                          {v ?? '—'}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <p className="text-label-12 font-normal text-ink-3">
                    {m.createdAt
                      ? t('ui.team.since', { date: date(m.createdAt) })
                      : t('ui.team.last30')}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
        {invites.length ? (
          <section aria-labelledby="h-pending" className="grid gap-2">
            <h2 id="h-pending" className="t-heading-16">
              {t('ui.team.pending', { n: invites.length })}
            </h2>
            <ul className="divide-y divide-line rounded-xl border border-dashed border-line-strong bg-surface">
              {invites.map((i) => (
                <li
                  key={i.id}
                  className="flex flex-wrap items-center gap-3 px-5 py-3 text-label-13"
                >
                  <span className="grid size-7 place-items-center rounded-full border border-dashed border-line-strong text-ink-3">
                    <UserPlus className="size-3.5" strokeWidth={1.75} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{i.email}</span>
                  <Badge>{t(`app.roles.${i.role as Role}`)}</Badge>
                  <span className="text-label-12 font-normal text-ink-3">
                    {t('ui.team.expires', { date: date(i.expiresAt) })}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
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
