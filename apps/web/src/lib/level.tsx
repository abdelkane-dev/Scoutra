'use client';
import * as React from 'react';
import { Segmented, toast } from '@scoutra/ui';
import { useT } from './i18n/client';
import type { Level } from './v2-api';

const KEY = 'scoutra_level';
const LEVELS: Level[] = ['guided', 'standard', 'expert'];
const isLevel = (v: unknown): v is Level => LEVELS.includes(v as Level);

const Ctx = React.createContext<{ level: Level; setLevel: (l: Level) => void }>({
  level: 'standard',
  setLevel: () => {},
});

/**
 * Niveau d'affichage (Guidé, Standard, Expert) : préférence d'interface mémorisée sur l'appareil
 * (pas une donnée métier). Il règle la densité : conseils visibles en Guidé, coûts et colonnes
 * techniques en Expert. `data-level` sur <html> permet aussi d'adapter en CSS.
 */
export function LevelProvider({ children }: { children: React.ReactNode }) {
  const [level, setLevelState] = React.useState<Level>('standard');
  React.useEffect(() => {
    const v = window.localStorage.getItem(KEY);
    if (isLevel(v)) setLevelState(v);
  }, []);
  React.useEffect(() => {
    document.documentElement.dataset.level = level;
  }, [level]);
  const setLevel = React.useCallback((l: Level) => {
    setLevelState(l);
    window.localStorage.setItem(KEY, l);
    document.cookie = `${KEY}=${l}; Path=/; Max-Age=31536000; SameSite=Lax`;
  }, []);
  const value = React.useMemo(() => ({ level, setLevel }), [level, setLevel]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLevel() {
  return React.useContext(Ctx);
}

export function LevelSwitch({ size = 'sm' }: { size?: 'sm' | 'md' }) {
  const t = useT();
  const { level, setLevel } = useLevel();
  return (
    <Segmented
      size={size}
      label={t('v2.level.label')}
      value={level}
      onChange={(l) => {
        setLevel(l);
        toast(t('v2.level.saved', { level: t(`v2.level.${l}`) }));
      }}
      options={LEVELS.map((l) => ({ value: l, label: t(`v2.level.${l}`) }))}
    />
  );
}
