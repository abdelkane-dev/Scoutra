import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { manifestOf } from '@scoutra/platform';
import { pageKit, AppHeader } from '@/components/app/page-kit';
import { PageBody } from '@/components/app/page-header';
import { ConnectorDetail } from '@/components/app/hub/detail';

type Props = { params: Promise<{ connector: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: manifestOf((await params).connector)?.name };
}

export default async function Page({ params }: Props) {
  const [{ ctx, t }, { connector }] = await Promise.all([pageKit(), params]);
  const manifest = manifestOf(connector);
  if (!manifest) notFound();
  return (
    <>
      <AppHeader
        t={t}
        ctx={ctx}
        title={manifest.name}
        extraCrumbs={[{ label: t('hub.title'), href: '/integrations' }]}
      />
      <PageBody>
        <Link
          href="/integrations"
          className="inline-flex min-h-8 items-center gap-1.5 justify-self-start text-label-13 text-ink-2 hover:text-ink max-sm:min-h-11"
        >
          <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden />
          {t('hub.back')}
        </Link>
        <ConnectorDetail id={manifest.id} />
      </PageBody>
    </>
  );
}
