import Link from 'next/link';
import { Check } from 'lucide-react';
import { ThemeToggle } from '@/components/theme-toggle';
import { Logo } from '@/components/brand/logo';
import { LocaleSwitch } from '@/components/locale-switch';
import { getT } from '@/lib/i18n/server';

/** Cadre des pages d'authentification : formulaire à gauche, aplat d'accent avec un fragment du produit à droite. */
export async function AuthShell({ children }: { children: React.ReactNode }) {
  const { t } = await getT();
  const log = [
    ['10:42:03', t('auth.asideLog1')],
    ['10:42:11', t('auth.asideLog2')],
    ['10:44:20', t('auth.asideLog3')],
    ['10:45:09', t('auth.asideLog4')],
  ];
  return (
    <div className="grid min-h-dvh bg-canvas lg:grid-cols-[minmax(0,1fr)_minmax(440px,560px)]">
      <div className="flex min-h-dvh flex-col px-5 py-6 sm:px-10">
        <header className="flex items-center justify-between gap-4">
          <Link href="/" aria-label={t('auth.back')}>
            <Logo />
          </Link>
          <span className="flex items-center gap-1">
            <LocaleSwitch label={t('marketing.nav.language')} />
            <ThemeToggle />
          </span>
        </header>
        <main id="contenu" className="flex flex-1 items-center justify-center py-12">
          <div className="w-full max-w-[420px]">{children}</div>
        </main>
        <footer className="flex flex-wrap justify-center gap-x-5 gap-y-1 text-label-12 font-normal text-ink-3">
          <span>{t('marketing.footer.copyright')}</span>
          <Link href="/privacy" className="hover:text-ink">
            {t('marketing.footer.privacy')}
          </Link>
          <Link href="/terms" className="hover:text-ink">
            {t('marketing.footer.terms')}
          </Link>
        </footer>
      </div>
      <aside
        aria-label={t('auth.demo')}
        className="relative hidden flex-col justify-between overflow-hidden border-l border-inverse-line bg-inverse p-12 text-inverse-ink lg:flex"
      >
        <span className="inline-flex h-6 w-fit items-center rounded-xs border border-dashed border-inverse-2/50 px-1.5 text-label-12 text-inverse-2">
          {t('auth.demo')}
        </span>
        <div>
          <p className="t-heading-28 max-w-[18ch] text-balance">{t('auth.asideTitle')}</p>
          <ol className="relative mt-10 grid gap-1">
            <span
              aria-hidden
              className="absolute bottom-5 left-[11px] top-5 w-0 border-l border-dashed border-inverse-line"
            />
            {log.map(([time, text], i) => (
              <li
                key={time}
                className="relative grid grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-4 py-2.5 text-copy-14"
              >
                <span
                  className={
                    i === log.length - 1
                      ? 'relative z-10 grid size-[22px] place-items-center rounded-full border border-accent bg-inverse'
                      : 'relative z-10 grid size-[22px] place-items-center rounded-full bg-accent text-on-accent'
                  }
                >
                  {i === log.length - 1 ? (
                    <i className="size-2 animate-[sc-pulse_1.2s_ease-in-out_infinite] rounded-full bg-accent" />
                  ) : (
                    <Check className="size-3" strokeWidth={3} aria-hidden />
                  )}
                </span>
                <span className="text-inverse-ink">{text}</span>
                <time className="text-label-12 font-normal text-inverse-2 tnum">{time}</time>
              </li>
            ))}
          </ol>
        </div>
        <p className="flex flex-wrap gap-1.5" aria-hidden>
          {['SN', 'CI', 'NG', 'MA', 'FR', 'GB', 'US', 'CA', 'BR', 'AE'].map((c) => (
            <abbr
              key={c}
              className="rounded-xs bg-white/[0.07] px-1.5 text-[11.5px] font-semibold leading-5 no-underline"
            >
              {c}
            </abbr>
          ))}
        </p>
      </aside>
    </div>
  );
}

export function AuthHeading({ title, lede }: { title: string; lede?: React.ReactNode }) {
  return (
    <div className="mb-8 grid gap-2">
      <h1 className="t-heading-28 text-balance">{title}</h1>
      {lede ? <p className="text-copy-14 text-ink-2">{lede}</p> : null}
    </div>
  );
}
