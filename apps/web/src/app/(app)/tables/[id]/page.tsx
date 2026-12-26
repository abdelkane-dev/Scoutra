import type { Metadata } from 'next';
import { pageKit, AppHeader, NotAllowed } from '@/components/app/page-kit';
import { PageBody } from '@/components/app/page-header';
import { TableGrid } from '@/components/app/v2/tables';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await pageKit();
  return { title: t('v2.tables.title') };
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { ctx, t, allowed } = await pageKit();
  if (!allowed(['prospect:read'])) return <NotAllowed t={t} ctx={ctx} title="v2.tables.title" />;
  const { id } = await params;
  return (
    <>
      <AppHeader
        t={t}
        ctx={ctx}
        title={t('v2.tables.title')}
        extraCrumbs={[{ label: t('v2.tables.title'), href: '/tables' }]}
      />
      <PageBody>
        <TableGrid id={id} />
      </PageBody>
    </>
  );
}
