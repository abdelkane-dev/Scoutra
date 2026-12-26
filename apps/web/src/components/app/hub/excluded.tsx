'use client';
import Link from 'next/link';
import { Ban } from 'lucide-react';
import { buttonVariants, cn } from '@scoutra/ui';
import { useT } from '@/lib/i18n/client';

/** Réseaux volontairement absents, et les portes ouvertes pour tout le reste. */
export function Excluded() {
  const t = useT();
  const links = [
    { href: '/integrations/zapier', label: 'Zapier' },
    { href: '/integrations/make', label: 'Make' },
    { href: '/integrations/n8n', label: 'n8n' },
    { href: '/settings/developers#keys', label: t('hub.excluded.api') },
    { href: '/settings/developers#webhooks', label: t('hub.excluded.webhooks') },
    { href: '/settings/developers#mcp', label: t('hub.excluded.mcp') },
  ];
  return (
    <div className="grid gap-px overflow-hidden rounded-lg border border-line bg-line lg:grid-cols-2">
      <section aria-labelledby="h-excluded" className="grid content-start gap-2 bg-canvas p-5">
        <h2 id="h-excluded" className="flex items-start gap-2 t-heading-16">
          <Ban className="mt-1 size-4 shrink-0 text-ink-3" strokeWidth={1.75} aria-hidden />
          {t('hub.excluded.title')}
        </h2>
        <p className="max-w-[60ch] text-copy-14 text-ink-2">{t('hub.excluded.body')}</p>
      </section>
      <section aria-labelledby="h-else" className="grid content-start gap-2 bg-surface p-5">
        <h2 id="h-else" className="t-heading-16">
          {t('hub.excluded.elseTitle')}
        </h2>
        <p className="max-w-[60ch] text-copy-14 text-ink-2">{t('hub.excluded.elseBody')}</p>
        <ul className="flex flex-wrap gap-2 pt-1">
          {links.map((l) => (
            <li key={l.href}>
              <Link
                href={l.href}
                className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }), 'max-sm:h-11')}
              >
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
