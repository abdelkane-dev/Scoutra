'use client';
import { useRouter } from 'next/navigation';
import { toast } from '@scoutra/ui';
import type { MessageKey } from '@scoutra/i18n';
import { useT } from '@/lib/i18n/client';
import { authErrorCode } from '@/lib/auth-client';

export const ROLES = ['owner', 'admin', 'manager', 'member', 'viewer', 'billing'] as const;
export type Role = (typeof ROLES)[number];
export function assignable(actor: Role): Role[] {
  if (actor === 'owner') return [...ROLES];
  if (actor === 'admin') return ['manager', 'member', 'viewer', 'billing'];
  return [];
}

/** Erreur d'action sensible : renvoie vers l'activation de la 2FA si nécessaire. */
export function useActionError() {
  const t = useT();
  const router = useRouter();
  return (err: { code?: string; message?: string; status?: number } | null | undefined) => {
    const code = authErrorCode(err);
    if (code === 'two_factor_required') {
      toast(t('auth.errors.two_factor_required'), {
        action: {
          label: t('app.shell.twoFactorCta'),
          onClick: () => router.push('/two-factor/setup?next=/team'),
        },
      });
      return;
    }
    const key = `auth.errors.${code}` as MessageKey;
    toast(t(key) === key ? t('auth.errors.unknown') : t(key));
  };
}

/* ---------------- Équipe (membres et invitations réels) ---------------- */
export type Member = {
  id: string;
  role: string;
  createdAt?: string | Date;
  user: { id: string; name: string; email: string };
};
export type Invitation = {
  id: string;
  email: string;
  role: string;
  status: string;
  expiresAt: string | Date;
};
