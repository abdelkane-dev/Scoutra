import type { Metadata } from 'next';
import { pageKit, AppHeader, NotAllowed } from '@/components/app/page-kit';
import { PageBody } from '@/components/app/page-header';
import { MissionForm } from '@/components/app/v2/missions';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await pageKit();
  return { title: t('v2.missions.form.title') };
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { ctx, t, allowed } = await pageKit();
  if (!allowed(['campaign:write']))
    return <NotAllowed t={t} ctx={ctx} title="v2.missions.form.title" />;
  const sp = await searchParams;
  // Pré-remplissage depuis « Démarrer » ou un modèle : textes bornés, codes pays ISO seulement.
  const countries = one(sp.countries)
    .split(',')
    .map((c) => c.trim().toUpperCase())
    .filter((c) => /^[A-Z]{2}$/.test(c))
    .slice(0, 30);
  return (
    <>
      <AppHeader
        t={t}
        ctx={ctx}
        title={t('v2.missions.form.title')}
        extraCrumbs={[{ label: t('v2.missions.title'), href: '/missions' }]}
      />
      <PageBody>
        <MissionForm
          initial={{
            name: one(sp.name).slice(0, 80),
            objective: one(sp.objective).slice(0, 600),
            countries,
          }}
        />
      </PageBody>
    </>
  );
}
