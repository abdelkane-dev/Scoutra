'use client';
import { useT } from '@/lib/i18n/client';
import { LevelSwitch, useLevel } from '@/lib/level';
import { HomeDashboard } from '../home-dashboard';
import { TodayView } from './today';

/** Accueil v2 : la file « Aujourd'hui » d'abord ; la vue d'ensemble ensuite (sauf en Guidé). */
export function HomeV2({ suggested }: { suggested: string[] }) {
  const t = useT();
  const { level } = useLevel();
  return (
    <>
      <TodayView />
      {level !== 'guided' ? (
        <section aria-labelledby="h-overview" className="grid gap-3 pt-4">
          <h2 id="h-overview" className="t-heading-20">
            {t('v2.today.overview')}
          </h2>
          <HomeDashboard suggested={suggested} />
        </section>
      ) : null}
    </>
  );
}

export function HomeLevel() {
  return <LevelSwitch />;
}
