import type { Metadata } from 'next';
import { Suspense } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { buttonVariants } from '@scoutra/ui';
import { pageKit, AppHeader, NotAllowed } from '@/components/app/page-kit';
import { PageBody } from '@/components/app/page-header';
import { ProspectsView } from '@/components/app/base-views';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await pageKit();
  return { title: t('work.base.prospectsTitle') };
}

export default async function Page() {
  const { ctx, t, allowed } = await pageKit();
  if (!allowed(['prospect:read']))
    return <NotAllowed t={t} ctx={ctx} title="work.base.prospectsTitle" />;
  return (
    <>
      <AppHeader
        t={t}
        ctx={ctx}
        section={{ label: t('app.nav.base') }}
        demo={false}
        title={t('work.base.prospectsTitle')}
        meta={t('crm.empty.prospectsBody')}
        actions={
          allowed(['prospect:write']) ? (
            <>
              <Link href="/search" className={buttonVariants({ variant: 'primary' })}>
                <Plus aria-hidden strokeWidth={1.75} />
                {t('home.newSearch')}
              </Link>
            </>
          ) : null
        }
      />
      <PageBody>
        <Suspense>
          <ProspectsView />
        </Suspense>
      </PageBody>
    </>
  );
}
