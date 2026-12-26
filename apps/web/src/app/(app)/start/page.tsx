import type { Metadata } from 'next';
import { pageKit, AppHeader, NotAllowed } from '@/components/app/page-kit';
import { PageBody } from '@/components/app/page-header';
import { StartFlow } from '@/components/app/v2/start';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await pageKit();
  return { title: t('v2.start.title') };
}

export default async function Page() {
  const { ctx, t, allowed } = await pageKit();
  if (!allowed(['campaign:write'])) return <NotAllowed t={t} ctx={ctx} title="v2.start.title" />;
  return (
    <>
      <AppHeader t={t} ctx={ctx} title={t('v2.start.title')} meta={t('v2.start.meta')} />
      <PageBody>
        <StartFlow />
      </PageBody>
    </>
  );
}
