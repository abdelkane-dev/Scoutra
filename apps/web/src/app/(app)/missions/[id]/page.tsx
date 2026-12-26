import type { Metadata } from 'next';
import { pageKit, AppHeader, NotAllowed } from '@/components/app/page-kit';
import { PageBody } from '@/components/app/page-header';
import { MissionDetail } from '@/components/app/v2/missions';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await pageKit();
  return { title: t('v2.missions.title') };
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { ctx, t, allowed } = await pageKit();
  if (!allowed(['campaign:read'])) return <NotAllowed t={t} ctx={ctx} title="v2.missions.title" />;
  const { id } = await params;
  return (
    <>
      <AppHeader
        t={t}
        ctx={ctx}
        title={t('v2.missions.title')}
        extraCrumbs={[{ label: t('v2.missions.title'), href: '/missions' }]}
      />
      <PageBody>
        <MissionDetail id={id} />
      </PageBody>
    </>
  );
}
