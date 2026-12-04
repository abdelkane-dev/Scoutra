import type { Metadata } from 'next';
import { pageKit, AppHeader, NotAllowed } from '@/components/app/page-kit';
import { PageBody } from '@/components/app/page-header';
import { PipelineBoard } from '@/components/app/pipeline-board';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await pageKit();
  return { title: t('work.pipeline.title') };
}

export default async function Page() {
  const { ctx, t, allowed } = await pageKit();
  if (!allowed(['pipeline:read']))
    return <NotAllowed t={t} ctx={ctx} title="work.pipeline.title" />;
  return (
    <>
      <AppHeader
        t={t}
        ctx={ctx}
        demo={false}
        section={{ label: t('app.nav.followup') }}
        title={t('work.pipeline.title')}
        meta={t('work.pipeline.moveHint')}
      />
      <PageBody>
        <PipelineBoard />
      </PageBody>
    </>
  );
}
