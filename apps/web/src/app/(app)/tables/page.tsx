import type { Metadata } from 'next';
import { pageKit, AppHeader, NotAllowed } from '@/components/app/page-kit';
import { PageBody } from '@/components/app/page-header';
import { NewTableButton, TablesList } from '@/components/app/v2/tables';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await pageKit();
  return { title: t('v2.tables.title') };
}

export default async function Page() {
  const { ctx, t, allowed } = await pageKit();
  if (!allowed(['prospect:read'])) return <NotAllowed t={t} ctx={ctx} title="v2.tables.title" />;
  return (
    <>
      <AppHeader
        t={t}
        ctx={ctx}
        title={t('v2.tables.title')}
        meta={t('v2.tables.meta')}
        actions={<NewTableButton />}
      />
      <PageBody>
        <TablesList />
      </PageBody>
    </>
  );
}
