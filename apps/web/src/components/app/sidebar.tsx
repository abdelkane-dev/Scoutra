'use client';
import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Check,
  ChevronsUpDown,
  Keyboard,
  Languages,
  Lock,
  LogOut,
  Plus,
  ShieldCheck,
  TerminalSquare,
  User,
} from 'lucide-react';
import {
  Avatar,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  Kbd,
  Tooltip,
} from '@scoutra/ui';
import { useFormat, useLocale, useT } from '@/lib/i18n/client';
import { authClient } from '@/lib/auth-client';
import { setLocaleCookie } from '@/lib/locale-cookie';
import { useCredits } from '@/lib/use-credits';
import { trialMessage } from '@/lib/trial';
import { LogoMark } from '@/components/brand/logo';
import { ThemeToggle } from '@/components/theme-toggle';
import { isActivePath, SPACES, spaceForPath, type NavItem, type NavSpace } from './nav-config';
import { useApp, usePerm } from './app-provider';

/** Espaces visibles pour le rôle courant (un espace sans page autorisée disparaît). */
export function useSpaces() {
  const { visible } = usePerm();
  return React.useMemo(
    () =>
      SPACES.map((s) => ({ ...s, items: s.items.filter((i) => visible(i.perm)) })).filter(
        (s) => s.items.length > 0,
      ),
    [visible],
  );
}

function initialsOf(name: string) {
  return (
    name
      .split(/\s+/)
      .map((w) => w[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'S'
  );
}

/* ---------------------------------------------------------------- Rail (espaces) */

export function Rail({
  activeSpace,
  onPickSpace,
  onShowShortcuts,
}: {
  activeSpace: NavSpace['id'];
  onPickSpace: (id: NavSpace['id']) => void;
  onShowShortcuts: () => void;
}) {
  const t = useT();
  const app = useApp();
  const spaces = useSpaces();
  const router = useRouter();
  return (
    <div className="flex h-full w-[76px] flex-col items-center gap-1 py-3">
      <Link
        href="/home"
        aria-label={t('app.nav.home')}
        className="mb-3 grid size-10 place-items-center rounded-md text-ink hover:bg-hover"
      >
        <LogoMark className="size-6" />
      </Link>
      <nav aria-label={t('ui.shell.spaces')} className="grid gap-1">
        {spaces.map((s) => {
          const Icon = s.icon;
          const active = s.id === activeSpace;
          return (
            <Tooltip key={s.id} content={t(s.hint)} side="right">
              <button
                type="button"
                aria-current={active ? 'true' : undefined}
                onClick={() => {
                  onPickSpace(s.id);
                  router.push(s.items[0]!.href);
                }}
                className={cn(
                  'group relative grid w-[70px] justify-items-center gap-1 rounded-md px-1 py-2 text-[10.5px] font-medium leading-3 tracking-[-0.01em] text-ink-3 transition-colors hover:text-ink',
                  active && 'text-ink',
                )}
              >
                <span
                  className={cn(
                    'grid size-9 place-items-center rounded-md transition-colors group-hover:bg-hover',
                    active &&
                      'bg-surface shadow-[0_0_0_1px_var(--line),0_1px_2px_rgba(0,0,0,0.05)]',
                  )}
                >
                  <Icon
                    className={cn('size-[18px]', active && 'text-accent-text')}
                    strokeWidth={1.75}
                    aria-hidden
                  />
                </span>
                <span className="max-w-full truncate">
                  {t(s.id === 'org' ? 'ui.spaces.orgRail' : s.label)}
                </span>
              </button>
            </Tooltip>
          );
        })}
      </nav>
      <span className="flex-1" />
      {app.user.platformOperator && app.mode === 'saas' ? (
        <Tooltip content={t('app.nav.operator')} side="right">
          <Link
            href="/operator"
            aria-label={t('app.nav.operator')}
            className="grid size-9 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink"
          >
            <TerminalSquare className="size-[18px]" strokeWidth={1.75} aria-hidden />
          </Link>
        </Tooltip>
      ) : null}
      <ThemeToggle />
      <UserMenu onShowShortcuts={onShowShortcuts} compact />
    </div>
  );
}

/* ---------------------------------------------------------------- Menu utilisateur */

export function UserMenu({
  onShowShortcuts,
  compact,
}: {
  onShowShortcuts: () => void;
  compact?: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const app = useApp();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          'flex items-center gap-2.5 rounded-md text-left hover:bg-hover',
          compact ? 'mt-1 size-10 justify-center' : 'w-full p-1.5',
        )}
        aria-label={t('app.shell.userMenu')}
      >
        <Avatar name={app.user.name} />
        {compact ? null : (
          <span className="min-w-0 flex-1 text-[13px] leading-[18px]">
            <b className="block truncate font-medium">{app.user.name}</b>
            <small className="block truncate text-label-12 font-normal text-ink-3">
              {app.user.email}
            </small>
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent side={compact ? 'right' : 'top'} align="end" className="w-64">
        <DropdownMenuLabel className="grid gap-0.5">
          <span className="truncate text-label-13 text-ink">{app.user.name}</span>
          <span className="truncate text-label-12 font-normal text-ink-3">{app.user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => router.push('/settings/profile')}>
          <User strokeWidth={1.75} aria-hidden />
          {t('app.shell.profile')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => router.push('/settings/security')}>
          <ShieldCheck strokeWidth={1.75} aria-hidden />
          {t('app.shell.security')}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            setLocaleCookie(locale === 'fr' ? 'en' : 'fr');
            router.refresh();
          }}
        >
          <Languages strokeWidth={1.75} aria-hidden />
          {t('app.shell.switchLanguage')}
          <DropdownMenuShortcut>{locale === 'fr' ? 'EN' : 'FR'}</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onShowShortcuts}>
          <Keyboard strokeWidth={1.75} aria-hidden />
          {t('app.shell.shortcuts')}
          <DropdownMenuShortcut>?</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={async () => {
            await authClient.signOut();
            router.replace('/login');
            router.refresh();
          }}
        >
          <LogOut strokeWidth={1.75} aria-hidden />
          {t('app.shell.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/* ---------------------------------------------------------------- Sélecteur d'organisation */

export function OrgSwitcher() {
  const t = useT();
  const fmt = useFormat();
  const router = useRouter();
  const app = useApp();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-hover"
        aria-label={t('app.shell.orgMenu')}
      >
        <span className="grid size-7 shrink-0 place-items-center rounded-[7px] bg-ink text-[11px] font-bold tracking-tight text-surface">
          {initialsOf(app.org.name)}
        </span>
        <span className="min-w-0 flex-1">
          <b className="block truncate text-[13.5px] font-semibold leading-[18px]">
            {app.org.name}
          </b>
          <small className="block truncate text-label-12 font-normal text-ink-3">
            {t(`app.roles.${app.org.role}`)} · {app.org.countryCode}
          </small>
        </span>
        <ChevronsUpDown className="size-4 text-ink-3" strokeWidth={1.75} aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-72" align="start">
        <DropdownMenuLabel>{t('app.shell.orgs')}</DropdownMenuLabel>
        {app.orgs.map((o) => (
          <DropdownMenuItem
            key={o.id}
            onSelect={async () => {
              if (o.id === app.org.id) return;
              await authClient.organization.setActive({ organizationId: o.id });
              router.refresh();
            }}
          >
            <span className="grid size-5 shrink-0 place-items-center rounded-[5px] bg-sunken text-[9.5px] font-bold text-ink-2">
              {initialsOf(o.name)}
            </span>
            <span className="truncate">{o.name}</span>
            {o.id === app.org.id ? (
              <Check className="ml-auto text-accent-text!" strokeWidth={1.75} aria-hidden />
            ) : null}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled>
          <Lock strokeWidth={1.75} aria-hidden />
          <span className="text-label-13">
            {t('app.shell.country', { country: fmt.country(app.org.countryCode) })}
          </span>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => router.push('/onboarding?new=1')}>
          <Plus strokeWidth={1.75} aria-hidden />
          {t('app.shell.createOrg')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/* ---------------------------------------------------------------- Lien de page */

export function NavLink({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const t = useT();
  const pathname = usePathname();
  const { needs2fa, can } = usePerm();
  const active = isActivePath(pathname, item.href);
  const locked = item.perm && !item.perm.some(can) && item.perm.some(needs2fa);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group relative flex h-8 shrink-0 items-center gap-2.5 rounded-md px-2.5 text-label-14 font-[480] text-ink-2 transition-colors hover:bg-hover hover:text-ink max-lg:h-11',
        active && 'bg-surface text-ink shadow-[0_0_0_1px_var(--line)] hover:bg-surface',
      )}
    >
      {active ? (
        <span className="absolute inset-y-2 left-0 w-[2px] rounded-full bg-accent" aria-hidden />
      ) : null}
      <Icon
        className={cn('size-4 shrink-0', active ? 'text-ink' : 'text-ink-3 group-hover:text-ink-2')}
        strokeWidth={1.75}
        aria-hidden
      />
      <span className="truncate">{t(item.label)}</span>
      <span className="ml-auto flex items-center gap-1">
        {locked ? (
          <Lock
            className="size-3.5 text-ink-3"
            strokeWidth={1.75}
            aria-label={t('app.common.needs2fa')}
          />
        ) : null}
        {item.key ? (
          <span
            className="hidden gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 lg:flex"
            aria-hidden
          >
            <Kbd>G</Kbd>
            <Kbd>{item.key === ',' ? ',' : item.key.toUpperCase()}</Kbd>
          </span>
        ) : null}
      </span>
    </Link>
  );
}

/* ---------------------------------------------------------------- Crédits */

export function CreditsMeter({ onNavigate }: { onNavigate?: () => void }) {
  const t = useT();
  const fmt = useFormat();
  const app = useApp();
  const { visible } = usePerm();
  const real = useCredits(app.mode === 'saas');
  if (app.mode !== 'saas') return null;
  const left = real?.balance ?? null;
  // Aucun crédit encore octroyé (pas d'abonnement, essai non déclenché) : on l'explique au lieu d'afficher « 0 / 1 000 ».
  const noGrant = left === 0 && !(real?.buckets?.length ?? 0);
  const total = left !== null ? Math.max(real?.plan?.monthlyCredits ?? 0, left, 1) : 1;
  const ratio = left !== null ? Math.min(1, Math.max(0, left / total)) : 0;
  const low = left !== null && ratio < 0.15;
  const body = (
    <>
      <span className="flex items-baseline justify-between gap-2 text-label-12 text-ink-3">
        <span>{t('app.shell.credits')}</span>
        <span className={cn('tnum', low && !noGrant && 'text-warn')}>
          {left === null
            ? '—'
            : noGrant
              ? fmt.n(0)
              : t('ui.shell.creditsOfTotal', { left: fmt.n(left), total: fmt.n(total) })}
        </span>
      </span>
      <span
        className="relative block h-1.5 overflow-hidden rounded-full bg-sunken"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={left ?? 0}
        aria-label={t('app.shell.credits')}
      >
        <span
          className={cn(
            'absolute inset-y-0 left-0 w-full origin-left rounded-full',
            low ? 'bg-warn' : 'bg-ink',
          )}
          style={{ transform: `scaleX(${ratio})` }}
        />
      </span>
      {noGrant ? (
        <span className="text-label-12 font-normal leading-4 text-ink-3">
          {trialMessage(real, t)}
        </span>
      ) : null}
    </>
  );
  return visible(['billing:read']) ? (
    <Link
      href="/settings/billing"
      onClick={onNavigate}
      title={t('app.shell.creditsLink')}
      className="grid gap-2 rounded-md px-2.5 py-2 hover:bg-hover"
    >
      {body}
    </Link>
  ) : (
    <div className="grid gap-2 px-2.5 py-2">{body}</div>
  );
}

/* ---------------------------------------------------------------- Panneau de l'espace */

export function SpacePanel({
  spaceId,
  onNavigate,
}: {
  spaceId?: NavSpace['id'];
  onNavigate?: () => void;
}) {
  const t = useT();
  const pathname = usePathname();
  const spaces = useSpaces();
  const current = spaces.find((s) => s.id === (spaceId ?? spaceForPath(pathname).id)) ?? spaces[0];
  if (!current) return null;
  return (
    <div className="flex h-full flex-col">
      <div className="px-2.5 pt-3">
        <OrgSwitcher />
      </div>
      <div className="px-5 pb-2 pt-6">
        <h2 className="text-[15px] font-semibold leading-5 [font-stretch:110%] tracking-[-0.01em]">
          {t(current.label)}
        </h2>
        <p className="mt-0.5 text-label-12 font-normal text-ink-3">{t(current.hint)}</p>
      </div>
      <nav
        aria-label={t(current.label)}
        className="grid min-h-0 flex-1 content-start gap-0.5 overflow-y-auto px-2.5 pb-3"
      >
        {current.items.map((i) => (
          <NavLink key={i.id} item={i} onNavigate={onNavigate} />
        ))}
      </nav>
      <div className="border-t border-line p-2.5">
        <CreditsMeter onNavigate={onNavigate} />
      </div>
    </div>
  );
}
