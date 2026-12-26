/** Thème d'affichage : clair, sombre ou celui du système (cookie lisible par le serveur, un an). */
export const THEME_COOKIE = 'scoutra_theme';
export type ThemePref = 'light' | 'dark' | 'system';

export function parseTheme(v: string | undefined | null): ThemePref {
  return v === 'light' || v === 'dark' ? v : 'system';
}

/** Applique le thème tout de suite (attribut data-theme) et le mémorise. */
export function applyTheme(pref: ThemePref) {
  const root = document.documentElement;
  if (pref === 'system') delete root.dataset.theme;
  else root.dataset.theme = pref;
  document.cookie = `${THEME_COOKIE}=${pref}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

/** Thème effectivement affiché (résout « système »). */
export function resolvedTheme(): 'light' | 'dark' {
  const t = document.documentElement.dataset.theme;
  if (t === 'light' || t === 'dark') return t;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
