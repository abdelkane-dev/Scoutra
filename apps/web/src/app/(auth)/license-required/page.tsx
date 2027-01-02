import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { count, schema, withTenant } from '@scoutra/db';
import type { MessageKey } from '@scoutra/i18n';
import { AuthHeading } from '@/components/auth/auth-shell';
import { getT } from '@/lib/i18n/server';
import { appDb } from '@/server/db';
import { getEnv } from '@/server/env';
import { licenseStateFor } from '@/server/license';
import { getSession } from '@/server/session';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t('ui.licenseRequired.title'), robots: { index: false } };
}

/**
 * Mode licence, jeton absent ou invalide : montre au client ce qu'il doit transmettre au vendeur
 * (identifiant de l'organisation et pays). Lecture limitée à SA propre organisation (RLS).
 */
export default async function LicenseRequiredPage() {
  if (getEnv().SCOUTRA_MODE !== 'license') redirect('/home');
  const s = await getSession();
  const orgId = s?.session.activeOrganizationId;
  if (!s || !orgId) redirect('/login');
  const { org, members } = await withTenant(
    await appDb(),
    { orgId, userId: s.user.id },
    async (tx) => {
      const [org] = await tx
        .select({
          id: schema.organizations.id,
          name: schema.organizations.name,
          countryCode: schema.organizations.countryCode,
        })
        .from(schema.organizations);
      const [{ n } = { n: 0 }] = await tx.select({ n: count() }).from(schema.members);
      return { org, members: n };
    },
  );
  if (!org) redirect('/login');
  const state = licenseStateFor(org, members);
  if (state.status !== 'invalid') redirect('/home');
  const { t } = await getT();
  const rows = [
    [t('ui.licenseRequired.org'), org.name],
    [t('ui.licenseRequired.orgId'), org.id],
    [t('ui.licenseRequired.country'), org.countryCode],
    [t('ui.licenseRequired.users'), String(members)],
  ];
  return (
    <>
      <AuthHeading title={t('ui.licenseRequired.title')} lede={t('ui.licenseRequired.lede')} />
      <dl className="mb-6 grid gap-3 rounded-lg border border-line bg-surface p-4">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-label-12 text-ink-3">{label}</dt>
            <dd className="text-copy-14 [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mb-6 text-copy-14 text-ink-2">
        {t(`ui.licenseRequired.reasons.${state.reason ?? 'format'}` as MessageKey)}
      </p>
      <Link href="/home" className="text-label-14 font-semibold text-accent-text underline">
        {t('ui.licenseRequired.retry')}
      </Link>
    </>
  );
}
