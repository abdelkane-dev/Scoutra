import type { Metadata } from 'next';
import { getT } from '@/lib/i18n/server';
import { AuthHeading } from '@/components/auth/auth-shell';
import { SuspendedActions } from '@/components/auth/suspended-actions';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t('ui.suspended.title'), robots: { index: false } };
}

/** Écran affiché quand l'organisation active a été suspendue (403 organization_suspended). */
export default async function SuspendedPage() {
  const { t } = await getT();
  return (
    <>
      <AuthHeading title={t('ui.suspended.title')} lede={t('ui.suspended.lede')} />
      <ul className="mb-8 grid gap-2 border-l-2 border-warn pl-4 text-copy-14 text-ink-2">
        <li>{t('ui.suspended.point1')}</li>
        <li>{t('ui.suspended.point2')}</li>
      </ul>
      <SuspendedActions />
    </>
  );
}
