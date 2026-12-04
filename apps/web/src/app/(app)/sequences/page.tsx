import type { Metadata } from 'next';
import { pageKit, AppHeader, NotAllowed } from '@/components/app/page-kit';
import { PageBody } from '@/components/app/page-header';
import { SequencesView } from '@/components/app/work-views';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await pageKit();
  return { title: t('work.sequences.title') };
}

export default async function Page() {
  const { ctx, t, allowed } = await pageKit();
  if (!allowed(['sequence:read']))
    return <NotAllowed t={t} ctx={ctx} title="work.sequences.title" />;
  return (
    <>
      <AppHeader
        t={t}
        ctx={ctx}
        demo={false}
        section={{ label: t('app.nav.followup') }}
        title={t('work.sequences.title')}
        meta={t('work.sequences.meta')}
      />
      <PageBody>
        <SequencesView />
      </PageBody>
    </>
  );
}
