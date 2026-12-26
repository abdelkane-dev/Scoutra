import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { isPlatformOperator } from '@scoutra/auth';
import { I18nProvider } from '@/lib/i18n/client';
import { getLocale, pickMessages } from '@/lib/i18n/server';
import { getEnv } from '@/server/env';
import { getSession, toUser } from '@/server/session';
import { OperatorShell } from '@/components/operator/operator-shell';

export const metadata: Metadata = { robots: { index: false }, title: 'Console opérateur' };

/**
 * Console opérateur (super-admin plateforme, mode SaaS). Vérification ICI côté serveur ;
 * chaque route /api/operator/* revérifie le rôle et la 2FA (masquer n'est jamais protéger).
 */
export default async function OperatorLayout({ children }: { children: React.ReactNode }) {
  const s = await getSession();
  if (!s) redirect('/login');
  const user = toUser(s.user, s.session);
  if (!isPlatformOperator(user.platformRole, getEnv().SCOUTRA_MODE)) notFound();
  // La console exige une session vérifiée par 2FA (comme /api/operator/*).
  if (!user.mfaVerified)
    redirect(user.twoFactorEnabled ? '/login?next=/operator' : '/two-factor/setup?next=/operator');
  const locale = await getLocale();
  return (
    <I18nProvider locale={locale} messages={pickMessages(locale, ['common', 'app', 'ui'])}>
      <OperatorShell user={{ name: user.name, email: user.email, twoFactor: user.mfaVerified }}>
        {children}
      </OperatorShell>
    </I18nProvider>
  );
}
