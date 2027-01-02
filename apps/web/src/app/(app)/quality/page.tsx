import type { Metadata } from 'next';
import { pageKit, AppHeader, NotAllowed } from '@/components/app/page-kit';
import { PageBody } from '@/components/app/page-header';
import { QualityView } from '@/components/app/quality-view';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await pageKit();
  return { title: t('quality.page.title') };
}

export default async function Page() {
  const { ctx, t, allowed } = await pageKit();
  if (!allowed(['quality:read'])) return <NotAllowed t={t} ctx={ctx} title="quality.page.title" />;
  return (
    <>
      <AppHeader
        t={t}
        ctx={ctx}
        section={{ label: t('app.nav.steering') }}
        title={t('quality.page.title')}
        meta={t('quality.page.meta')}
      />
      <PageBody>
        <QualityView />
      </PageBody>
    </>
  );
}
