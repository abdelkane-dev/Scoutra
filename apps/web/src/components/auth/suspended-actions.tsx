'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@scoutra/ui';
import { useT } from '@/lib/i18n/client';
import { authClient } from '@/lib/auth-client';

/** Actions de l'écran « organisation suspendue » : changer d'organisation, écrire au support, se déconnecter. */
export function SuspendedActions() {
  const t = useT();
  const router = useRouter();
  const [orgs, setOrgs] = React.useState<{ id: string; name: string }[]>([]);
  React.useEffect(() => {
    void authClient.organization.list().then((r) => setOrgs(r.data ?? []));
  }, []);
  return (
    <div className="grid gap-4">
      {orgs.length > 1 ? (
        <div className="grid gap-2">
          <p className="text-label-13 text-ink-2">{t('ui.suspended.switch')}</p>
          {orgs.map((o) => (
            <Button
              key={o.id}
              className="justify-start"
              onClick={async () => {
                await authClient.organization.setActive({ organizationId: o.id });
                router.replace('/home');
                router.refresh();
              }}
            >
              {o.name}
            </Button>
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <a
          href="mailto:support@scoutra.ai"
          className="inline-flex h-10 items-center rounded-md bg-ink px-4 text-label-14 text-surface hover:bg-ink/85"
        >
          {t('ui.suspended.contact')}
        </a>
        <Button
          size="lg"
          variant="ghost"
          onClick={async () => {
            await authClient.signOut();
            router.replace('/login');
          }}
        >
          {t('app.shell.signOut')}
        </Button>
      </div>
    </div>
  );
}
