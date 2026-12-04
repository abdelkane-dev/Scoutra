import type { Metadata } from 'next';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { suggestPlaybooks } from '@scoutra/agents';
import type { AccountType, Sector } from '@scoutra/core';
import { buttonVariants, Panel, PanelHeader, PanelTitle } from '@scoutra/ui';
import { pageKit, AppHeader } from '@/components/app/page-kit';
import { PageBody } from '@/components/app/page-header';
import { HomeDashboard } from '@/components/app/home-dashboard';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await pageKit();
  return { title: t('home.title') };
}

export default async function HomePage() {
  const { ctx, t, locale, allowed } = await pageKit();
  const date = new Intl.DateTimeFormat(locale === 'fr' ? 'fr-FR' : 'en-US', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date());
  const first = ctx.user.name.split(' ')[0] ?? ctx.user.name;
  const header = (
    <AppHeader
      t={t}
      ctx={ctx}
      demo={false}
      title={t('home.greeting', { name: first })}
      meta={date}
      actions={
        allowed(['campaign:write']) ? (
          <Link href="/search" className={buttonVariants({ variant: 'primary' })}>
            <Plus aria-hidden strokeWidth={1.75} />
            {t('home.newSearch')}
          </Link>
        ) : null
      }
    />
  );

  // Rôle facturation : aucune donnée de prospection.
  if (ctx.org.dataScope === 'none') {
    return (
      <>
        {header}
        <PageBody>
          <Panel>
            <PanelHeader>
              <PanelTitle>{t('home.billingTitle')}</PanelTitle>
            </PanelHeader>
            <p className="px-4 py-4 text-copy-14 text-ink-2">
              {t('home.billingLede')}{' '}
              <Link
                href="/settings/billing"
                className="font-medium text-accent-text hover:underline"
              >
                {t('home.openBilling')}
              </Link>
            </p>
          </Panel>
        </PageBody>
      </>
    );
  }

  const suggested = suggestPlaybooks(
    ctx.org.accountType as AccountType | null,
    ctx.org.sectors as Sector[],
  )
    .slice(0, 4)
    .map((r) => r.model);
  return (
    <>
      {header}
      <PageBody>
        <HomeDashboard suggested={suggested} />
      </PageBody>
    </>
  );
}
