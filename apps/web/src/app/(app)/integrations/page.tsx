import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { cn } from '@scoutra/ui';
import { pageKit, AppHeader } from '@/components/app/page-kit';
import { PageBody } from '@/components/app/page-header';
import { IntegrationsView } from '@/components/app/admin-views';
import { HubCatalogView } from '@/components/app/hub/catalog';
import { FlowView } from '@/components/app/hub/flow';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await pageKit();
  return { title: t('hub.title') };
}

const VIEWS = ['catalog', 'flows', 'sources'] as const;

export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const [{ ctx, t }, sp] = await Promise.all([pageKit(), searchParams]);
  const view = VIEWS.find((v) => v === sp.view) ?? 'catalog';
  return (
    <>
      <AppHeader
        t={t}
        ctx={ctx}
        title={t('hub.title')}
        meta={t('hub.meta')}
        tabs={
          <nav aria-label={t('hub.views.label')} className="flex gap-5 overflow-x-auto">
            {VIEWS.map((v) => (
              <Link
                key={v}
                href={v === 'catalog' ? '/integrations' : `/integrations?view=${v}`}
                aria-current={v === view ? 'page' : undefined}
                className={cn(
                  'flex h-11 items-center whitespace-nowrap border-b-2 text-label-14',
                  v === view ? 'border-ink text-ink' : 'border-transparent text-ink-3',
                )}
              >
                {t(`hub.views.${v}`)}
              </Link>
            ))}
          </nav>
        }
      />
      <PageBody>
        <Suspense>
          {view === 'flows' ? (
            <FlowView />
          ) : view === 'sources' ? (
            <IntegrationsView />
          ) : (
            <HubCatalogView />
          )}
        </Suspense>
      </PageBody>
    </>
  );
}
