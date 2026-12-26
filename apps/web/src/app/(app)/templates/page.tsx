import type { Metadata } from 'next';
import { pageKit, AppHeader, NotAllowed } from '@/components/app/page-kit';
import { PageBody } from '@/components/app/page-header';
import { TemplateGallery } from '@/components/app/v2/templates';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await pageKit();
  return { title: t('v2.templates.title') };
}

export default async function Page() {
  const { ctx, t, allowed } = await pageKit();
  if (!allowed(['campaign:read'])) return <NotAllowed t={t} ctx={ctx} title="v2.templates.title" />;
  return (
    <>
      <AppHeader t={t} ctx={ctx} title={t('v2.templates.title')} meta={t('v2.templates.meta')} />
      <PageBody>
        <TemplateGallery />
      </PageBody>
    </>
  );
}
