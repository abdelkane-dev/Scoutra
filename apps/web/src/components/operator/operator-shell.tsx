'use client';
import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowLeft, Building2, HeartPulse, KeyRound, ScrollText, ShieldAlert } from 'lucide-react';
import { cn, Toaster, TooltipProvider } from '@scoutra/ui';
import { MotionConfig } from 'motion/react';
import { useT } from '@/lib/i18n/client';
import { LogoMark } from '@/components/brand/logo';
import { ThemeToggle } from '@/components/theme-toggle';

const TABS = [
  { href: '/operator', label: 'ui.operator.tabs.orgs', icon: Building2 },
  { href: '/operator/health', label: 'ui.operator.tabs.health', icon: HeartPulse },
  { href: '/operator/audit', label: 'ui.operator.tabs.audit', icon: ScrollText },
  { href: '/operator/licenses', label: 'ui.operator.tabs.licenses', icon: KeyRound },
] as const;

/** Coquille de la console opérateur : bandeau sombre distinct de l'espace client. */
export function OperatorShell({
  user,
  children,
}: {
  user: { name: string; email: string; twoFactor: boolean };
  children: React.ReactNode;
}) {
  const t = useT();
  const pathname = usePathname();
  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider delayDuration={300}>
        <a className="skip-link" href="#contenu">
          {t('app.shell.skip')}
        </a>
        <div className="min-h-dvh bg-canvas text-copy-14">
          <header className="border-b border-inverse-line bg-inverse text-inverse-ink">
            <div className="mx-auto flex h-14 max-w-[1400px] items-center gap-3 px-4 sm:px-8">
              <LogoMark className="size-6" />
              <span className="text-label-14 font-semibold [font-stretch:110%]">
                {t('app.nav.operator')}
              </span>
              <span className="rounded-xs bg-accent px-1.5 text-[11px] font-bold leading-5 text-on-accent">
                {t('ui.operator.badge')}
              </span>
              <span className="flex-1" />
              <span className="hidden text-label-12 font-normal text-inverse-2 sm:inline">
                {user.email}
              </span>
              <ThemeToggle className="text-inverse-2 hover:bg-white/10 hover:text-inverse-ink" />
              <Link
                href="/home"
                className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-label-13 text-inverse-2 hover:bg-white/10 hover:text-inverse-ink"
              >
                <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden />
                <span className="max-sm:sr-only">{t('ui.operator.backToApp')}</span>
              </Link>
            </div>
            <nav aria-label={t('app.nav.operator')} className="mx-auto max-w-[1400px] px-4 sm:px-8">
              <ul className="flex gap-6 overflow-x-auto">
                {TABS.map((tab) => {
                  const active =
                    tab.href === '/operator'
                      ? pathname === '/operator'
                      : pathname.startsWith(tab.href);
                  const Icon = tab.icon;
                  return (
                    <li key={tab.href}>
                      <Link
                        href={tab.href}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'inline-flex h-11 items-center gap-2 border-b-2 border-transparent text-label-14 text-inverse-2 hover:text-inverse-ink',
                          active && 'border-accent text-inverse-ink',
                        )}
                      >
                        <Icon className="size-4" strokeWidth={1.75} aria-hidden />
                        {t(tab.label)}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </header>
          {!user.twoFactor ? (
            <p className="flex flex-wrap items-center gap-2 border-b border-warn/25 bg-warn-soft px-4 py-2 text-label-13 text-warn sm:px-8">
              <ShieldAlert className="size-4" strokeWidth={1.75} aria-hidden />
              {t('ui.operator.need2fa')}
              <Link href="/two-factor/setup?next=/operator" className="font-semibold underline">
                {t('app.shell.twoFactorCta')}
              </Link>
            </p>
          ) : null}
          <main id="contenu" className="mx-auto grid max-w-[1400px] gap-6 px-4 py-8 sm:px-8">
            {children}
          </main>
        </div>
        <Toaster closeLabel={t('app.common.close')} />
      </TooltipProvider>
    </MotionConfig>
  );
}
