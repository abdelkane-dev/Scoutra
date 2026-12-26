import type { Metadata } from 'next';
import { EmptyState } from '@scoutra/ui';
import { pageKit } from '@/components/app/page-kit';
import { DevelopersView } from '@/components/app/v2/developers';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await pageKit();
  return { title: t('v2.dev.title') };
}

export default async function Page() {
  const { t, allowed } = await pageKit();
  return (
    <>
      <div className="grid gap-0.5">
        <h2 className="t-heading-16">{t('v2.dev.title')}</h2>
        <p className="text-copy-14 text-ink-3">{t('v2.dev.meta')}</p>
      </div>
      {allowed(['apikey:manage']) ? (
        <DevelopersView />
      ) : (
        <EmptyState art="shield" title={t('app.shell.notAllowedTitle')} />
      )}
    </>
  );
}
