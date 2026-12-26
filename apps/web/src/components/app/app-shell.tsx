'use client';
import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Search,
  Plus,
  ListChecks,
  UserPlus,
  Languages,
  Keyboard,
  ShieldAlert,
  Eye,
  PanelLeft,
  SunMoon,
  MoreHorizontal,
  Plug,
  Waypoints,
} from 'lucide-react';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Kbd,
  Sheet,
  SheetContent,
  SheetTitle,
  Tooltip,
  cn,
  Toaster,
  TooltipProvider,
  Button,
} from '@scoutra/ui';
import { MotionConfig } from 'motion/react';
import type { MessageKey } from '@scoutra/i18n';
import { useLocale, useT } from '@/lib/i18n/client';
import { setLocaleCookie } from '@/lib/locale-cookie';
import { useApi } from '@/lib/use-api';
import type { ApiProspectItem } from '@/lib/api-types';
import { LogoMark } from '@/components/brand/logo';
import { applyTheme, resolvedTheme } from '@/lib/theme';
import { HUB, type HubCatalog } from '@/lib/hub-api';
import { ALL_ITEMS } from './nav-config';
import {
  NavLink,
  Rail,
  SpacePanel,
  CreditsMeter,
  OrgSwitcher,
  UserMenu,
  useSpaces,
} from './sidebar';
import { spaceForPath, type NavSpace } from './nav-config';
import { Notifications } from './notifications';
import { useApp, usePerm } from './app-provider';

const PANEL_KEY = 'scoutra.panel.open';

function isTyping(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null;
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
}

const TWO_FA_LABELS: Partial<Record<string, MessageKey>> = {
  'prospect:export': 'app.nav.exports',
  'apikey:manage': 'app.nav.integrations',
  'integration:manage': 'app.nav.integrations',
  'member:invite': 'app.shell.inviteMember',
  'billing:manage': 'app.nav.settings',
  'compliance:manage': 'app.nav.compliance',
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const app = useApp();
  const { visible } = usePerm();
  const [palette, setPalette] = React.useState(false);
  const [help, setHelp] = React.useState(false);
  const pathname = usePathname();
  const spaces = useSpaces();
  const routeSpace = spaceForPath(pathname).id;
  const [space, setSpace] = React.useState<NavSpace['id']>(routeSpace);
  const [mobileSpace, setMobileSpace] = React.useState<NavSpace['id'] | null>(null);
  const [panelOpen, setPanelOpen] = React.useState(true);
  React.useEffect(() => setSpace(routeSpace), [routeSpace]);
  React.useEffect(() => {
    if (window.localStorage.getItem(PANEL_KEY) === '0') setPanelOpen(false);
  }, []);
  const togglePanel = React.useCallback(() => {
    setPanelOpen((o) => {
      window.localStorage.setItem(PANEL_KEY, o ? '0' : '1');
      return !o;
    });
  }, []);
  const items = ALL_ITEMS.filter((i) => visible(i.perm));
  // Prospects récents réels, chargés à l'ouverture de la palette.
  const recent = useApi<{ items: ApiProspectItem[] }>(
    palette && visible(['prospect:read'])
      ? '/api/prospects?delivered=true&sort=recent&limit=8'
      : null,
  );

  // Catalogue réel des connecteurs, chargé à l'ouverture de la palette.
  const hub = useApi<HubCatalog>(palette ? HUB.connectors : null);

  // Raccourcis : ⌘K / Ctrl+K, « ? », et « G puis lettre » (façon Linear).
  React.useEffect(() => {
    let g = 0;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((p) => !p);
        return;
      }
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '?') {
        setHelp(true);
        return;
      }
      if (e.key === '[') {
        e.preventDefault();
        togglePanel();
        return;
      }
      if (e.key.toLowerCase() === 'g') {
        g = Date.now();
        return;
      }
      if (Date.now() - g < 1200) {
        const target = items.find((i) => i.key === e.key.toLowerCase());
        g = 0;
        if (target) {
          e.preventDefault();
          router.push(target.href);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [items, router, togglePanel]);

  const go = (href: string) => {
    setPalette(false);
    router.push(href);
  };
  const blocked = app.org.needsTwoFactor
    .map((a) => TWO_FA_LABELS[a])
    .filter((k, i, arr): k is MessageKey => !!k && arr.indexOf(k) === i)
    .map((k) => t(k).toLowerCase());

  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider delayDuration={300}>
        <a className="skip-link" href="#contenu">
          {t('app.shell.skip')}
        </a>
        <div className="flex min-h-dvh bg-rail text-copy-14">
          {/* Rail des espaces (bureau) */}
          <aside className="sticky top-0 hidden h-dvh shrink-0 lg:block">
            <Rail
              activeSpace={space}
              onPickSpace={setSpace}
              onShowShortcuts={() => setHelp(true)}
            />
          </aside>
          {/* Panneau des pages de l'espace (bureau, repliable avec « [ ») */}
          {panelOpen ? (
            <aside className="sticky top-0 hidden h-dvh w-[244px] shrink-0 lg:block">
              <SpacePanel spaceId={space} />
            </aside>
          ) : null}
          <div className="flex min-w-0 flex-1 flex-col lg:py-2 lg:pr-2">
            <div className="flex min-h-full min-w-0 flex-1 flex-col bg-canvas lg:overflow-clip lg:rounded-xl lg:border lg:border-line lg:shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
              {/* Barre de commande */}
              <div className="sticky top-0 z-30 flex h-[52px] items-center gap-2 border-b border-line bg-canvas/85 px-3 backdrop-blur-md sm:px-4">
                <Link href="/home" aria-label={t('app.nav.home')} className="lg:hidden">
                  <LogoMark className="size-6" />
                </Link>
                <Tooltip content={t(panelOpen ? 'ui.shell.hidePanel' : 'ui.shell.showPanel')}>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="max-lg:hidden"
                    aria-label={t(panelOpen ? 'ui.shell.hidePanel' : 'ui.shell.showPanel')}
                    aria-pressed={panelOpen}
                    onClick={togglePanel}
                  >
                    <PanelLeft strokeWidth={1.75} aria-hidden />
                  </Button>
                </Tooltip>
                <button
                  type="button"
                  onClick={() => setPalette(true)}
                  className="group flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-md border border-line bg-surface px-3 text-left text-label-13 font-normal text-ink-3 transition-colors hover:border-line-strong sm:max-w-[520px]"
                >
                  <Search className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
                  <span className="flex-1 truncate">{t('ui.shell.commandBar')}</span>
                  <Kbd aria-hidden className="max-sm:hidden">
                    ⌘K
                  </Kbd>
                </button>
                <span className="flex-1 max-sm:hidden" />
                <Notifications />
                {visible(['campaign:write']) && pathname !== '/search' ? (
                  <Link
                    href="/search"
                    className="inline-flex h-9 shrink-0 items-center gap-2 rounded-md bg-accent px-3 text-label-14 text-on-accent transition-colors hover:bg-accent-hover max-sm:size-9 max-sm:justify-center max-sm:px-0"
                    aria-label={t('app.shell.newSearch')}
                  >
                    <Plus className="size-4" strokeWidth={2} aria-hidden />
                    <span className="max-sm:hidden">{t('app.shell.newSearch')}</span>
                  </Link>
                ) : null}
              </div>
              {app.rolePreview ? (
                <div className="flex flex-wrap items-center gap-2 border-b border-line bg-ink px-4 py-1.5 text-label-13 text-surface sm:px-6">
                  <Eye className="size-4" strokeWidth={1.75} aria-hidden />
                  {t('app.shell.rolePreview', { role: t(`app.roles.${app.org.role}`) })}
                  <button
                    type="button"
                    className="ml-auto underline underline-offset-2"
                    onClick={() => {
                      document.cookie = 'scoutra_ui_role=; Path=/; Max-Age=0';
                      router.refresh();
                    }}
                  >
                    {t('app.shell.rolePreviewReset')}
                  </button>
                </div>
              ) : null}
              {blocked.length ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-warn/25 bg-warn-soft px-4 py-2 text-label-13 text-warn sm:px-6">
                  <ShieldAlert className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
                  <span className="min-w-0 flex-1">
                    {t('app.shell.twoFactorBanner', { actions: blocked.join(', ') })}
                  </span>
                  <Link
                    href="/two-factor/setup?next=/home"
                    className="font-semibold underline underline-offset-2"
                  >
                    {t('app.shell.twoFactorCta')}
                  </Link>
                </div>
              ) : null}
              <main id="contenu" className="min-w-0 flex-1 pb-[84px] lg:pb-0">
                {children}
              </main>
            </div>
          </div>
        </div>

        {/* Barre d'onglets (mobile) : un onglet par espace, les pages s'ouvrent dans une feuille. */}
        <nav
          aria-label={t('ui.shell.spaces')}
          className="fixed inset-x-0 bottom-0 z-40 grid border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
          style={{ gridTemplateColumns: `repeat(${Math.min(spaces.length, 5)}, minmax(0, 1fr))` }}
        >
          {spaces.slice(0, 4).map((s) => {
            const Icon = s.icon;
            const active = s.id === routeSpace;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setMobileSpace(s.id)}
                aria-current={active ? 'true' : undefined}
                className={cn(
                  'grid h-[60px] place-content-center justify-items-center gap-1 text-[11px] font-medium text-ink-3',
                  active && 'text-ink',
                )}
              >
                <Icon
                  className={cn('size-5', active && 'text-accent-text')}
                  strokeWidth={1.75}
                  aria-hidden
                />
                {t(s.label)}
              </button>
            );
          })}
          {spaces.length > 4 ? (
            <button
              type="button"
              onClick={() => setMobileSpace('org')}
              className={cn(
                'grid h-[60px] place-content-center justify-items-center gap-1 text-[11px] font-medium text-ink-3',
                spaces.slice(4).some((s) => s.id === routeSpace) && 'text-ink',
              )}
            >
              <MoreHorizontal className="size-5" strokeWidth={1.75} aria-hidden />
              {t('ui.shell.more')}
            </button>
          ) : null}
        </nav>
        <Sheet open={mobileSpace !== null} onOpenChange={(o) => !o && setMobileSpace(null)}>
          <SheetContent side="bottom" closeLabel={t('app.common.close')} className="lg:hidden">
            <SheetTitle className="sr-only">{t('app.nav.main')}</SheetTitle>
            <div className="grid gap-4 overflow-y-auto px-3 pb-4 pt-3">
              <span className="mx-auto h-1 w-10 rounded-full bg-line-strong" aria-hidden />
              <OrgSwitcher />
              {(mobileSpace === 'org' && spaces.length > 4
                ? spaces.slice(4)
                : spaces.filter((s) => s.id === mobileSpace)
              ).map((s) => (
                <div key={s.id} className="grid gap-0.5">
                  <p className="px-2.5 pb-1 text-label-12 text-ink-3">{t(s.label)}</p>
                  {s.items.map((i) => (
                    <NavLink key={i.id} item={i} onNavigate={() => setMobileSpace(null)} />
                  ))}
                </div>
              ))}
              <CreditsMeter onNavigate={() => setMobileSpace(null)} />
              <div className="border-t border-line pt-2">
                <UserMenu onShowShortcuts={() => setHelp(true)} />
              </div>
            </div>
          </SheetContent>
        </Sheet>

        <CommandDialog open={palette} onOpenChange={setPalette} title={t('app.shell.commandTitle')}>
          <CommandInput placeholder={t('app.shell.searchPlaceholder')} />
          <CommandList>
            <CommandEmpty>{t('app.shell.commandEmpty')}</CommandEmpty>
            <CommandGroup heading={t('app.shell.actions')}>
              {visible(['campaign:write']) ? (
                <CommandItem onSelect={() => go('/search')}>
                  <Plus aria-hidden strokeWidth={1.75} />
                  {t('app.shell.newSearch')}
                </CommandItem>
              ) : null}
              {visible(['task:write']) ? (
                <CommandItem onSelect={() => go('/tasks?new=1')}>
                  <ListChecks aria-hidden strokeWidth={1.75} />
                  {t('app.shell.newTask')}
                </CommandItem>
              ) : null}
              {visible(['member:invite']) ? (
                <CommandItem onSelect={() => go('/team?invite=1')}>
                  <UserPlus aria-hidden strokeWidth={1.75} />
                  {t('app.shell.inviteMember')}
                </CommandItem>
              ) : null}
              <CommandItem
                onSelect={() => {
                  setPalette(false);
                  setLocaleCookie(locale === 'fr' ? 'en' : 'fr');
                  router.refresh();
                }}
              >
                <Languages aria-hidden strokeWidth={1.75} />
                {t('app.shell.switchLanguage')}
              </CommandItem>
              <CommandItem
                onSelect={() => {
                  setPalette(false);
                  applyTheme(resolvedTheme() === 'dark' ? 'light' : 'dark');
                }}
              >
                <SunMoon aria-hidden strokeWidth={1.75} />
                {t('ui.theme.toggle')}
              </CommandItem>
              <CommandItem
                onSelect={() => {
                  setPalette(false);
                  setHelp(true);
                }}
              >
                <Keyboard aria-hidden strokeWidth={1.75} />
                {t('app.shell.shortcuts')}
              </CommandItem>
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup heading={t('app.shell.goTo')}>
              {items.map((i) => {
                const Icon = i.icon;
                return (
                  <CommandItem
                    key={i.id}
                    value={`${t(i.label)} ${i.id}`}
                    onSelect={() => go(i.href)}
                  >
                    <Icon aria-hidden strokeWidth={1.75} />
                    {t(i.label)}
                    {i.key ? (
                      <span className="ml-auto flex gap-0.5" aria-hidden>
                        <Kbd>G</Kbd>
                        <Kbd>{i.key.toUpperCase()}</Kbd>
                      </span>
                    ) : null}
                  </CommandItem>
                );
              })}
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup heading={t('hub.palette.group')}>
              <CommandItem onSelect={() => go('/integrations')}>
                <Plug aria-hidden strokeWidth={1.75} />
                {t('hub.palette.connect')}
              </CommandItem>
              <CommandItem onSelect={() => go('/integrations?view=flows')}>
                <Waypoints aria-hidden strokeWidth={1.75} />
                {t('hub.palette.flows')}
              </CommandItem>
              {(hub.data?.items ?? []).map((c) => (
                <CommandItem
                  key={c.id}
                  value={`${c.name} ${t(`hub.categories.${c.category}`)} ${c.id}`}
                  onSelect={() => go(`/integrations/${c.id}`)}
                >
                  <span className="font-medium text-ink">{c.name}</span>
                  <span className="truncate text-ink-3">{t(`hub.categories.${c.category}`)}</span>
                </CommandItem>
              ))}
            </CommandGroup>
            {visible(['prospect:read']) ? (
              <>
                <CommandSeparator />
                <CommandGroup heading={t('app.shell.recentProspects')}>
                  {(recent.data?.items ?? []).map((p) => (
                    <CommandItem
                      key={p.id}
                      value={`${p.displayName} ${p.city ?? ''} ${p.id}`}
                      onSelect={() => go(`/prospects?open=${p.id}`)}
                    >
                      <span className="font-medium text-ink">{p.displayName}</span>
                      <span className="truncate text-ink-3">{p.city}</span>
                      <span className="ml-auto text-label-12 text-ink-3 tnum">{p.score ?? ''}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            ) : null}
          </CommandList>
        </CommandDialog>

        <Dialog open={help} onOpenChange={setHelp}>
          <DialogContent closeLabel={t('app.common.close')}>
            <DialogHeader>
              <DialogTitle>{t('app.shell.shortcutsTitle')}</DialogTitle>
              <DialogDescription>{t('app.shell.shortcutsLede')}</DialogDescription>
            </DialogHeader>
            <dl className="grid gap-px overflow-hidden rounded-md border border-line bg-line text-copy-14">
              {[
                [t('app.shell.openPalette'), ['⌘', 'K']],
                [t('app.shell.showShortcuts'), ['?']],
                [t('ui.shell.togglePanel'), ['[']],
                ...items
                  .filter((i) => i.key)
                  .map((i) => [t(i.label), ['G', i.key!.toUpperCase()]] as const),
              ].map(([label, keys]) => (
                <div
                  key={label as string}
                  className="flex items-center justify-between bg-surface px-3 py-2"
                >
                  <dt>{label as string}</dt>
                  <dd className="flex items-center gap-1">
                    {(keys as readonly string[]).map((k, idx) => (
                      <React.Fragment key={k + idx}>
                        {idx > 0 && keys[0] === 'G' ? (
                          <span className="text-label-12 text-ink-3">{t('app.shell.then')}</span>
                        ) : null}
                        <Kbd className="h-5 min-w-5 text-[12px]">{k}</Kbd>
                      </React.Fragment>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </DialogContent>
        </Dialog>
        <Toaster closeLabel={t('app.common.close')} />
      </TooltipProvider>
    </MotionConfig>
  );
}
