import type { Metadata } from 'next';
import { suggestPlaybooks } from '@scoutra/agents';
import type { AccountType, Sector } from '@scoutra/core';
import { pageKit, AppHeader } from '@/components/app/page-kit';
import { PageBody } from '@/components/app/page-header';
import { BillingHome } from '@/components/app/home-dashboard';
import { HomeLevel, HomeV2 } from '@/components/app/v2/home';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await pageKit();
  return { title: t('home.title') };
}

export default async function HomePage() {
  const { ctx, t, locale } = await pageKit();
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
        <>
          <span className="inline-flex h-7 items-center rounded-md border border-line bg-surface px-2.5 text-label-12 text-ink-2">
            {t(`app.roles.${ctx.org.role}`)}
          </span>
          {ctx.org.dataScope !== 'none' ? <HomeLevel /> : null}
        </>
      }
    />
  );

  // Rôle facturation : aucune donnée de prospection.
  if (ctx.org.dataScope === 'none') {
    return (
      <>
        {header}
        <PageBody>
          <BillingHome />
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
        <HomeV2 suggested={suggested} />
      </PageBody>
    </>
  );
}
