'use client';
import * as React from 'react';
import { Send } from 'lucide-react';
import { Button, Checkbox, Label, Panel, PanelHeader, PanelTitle, toast } from '@scoutra/ui';
import type { ApiProspectItem } from '@/lib/api-types';
import { apiSend } from '@/lib/api';
import { HUB, type ManagedConnection } from '@/lib/hub-api';
import { useT } from '@/lib/i18n/client';
import { useV2 } from '@/lib/v2-api';
import { Gate } from '../v2/shared';

/** Ajout VALIDÉ de prospects à la campagne du client : rien ne part sans cette liste cochée. */
export function OutreachSend({
  conn,
  name,
  onQueued,
}: {
  conn: ManagedConnection;
  name: string;
  onQueued: () => void;
}) {
  const t = useT();
  const list = useV2<{ items: ApiProspectItem[] }>(
    '/api/prospects?delivered=true&sort=recent&limit=50',
  );
  const [picked, setPicked] = React.useState<string[]>([]);
  const [consent, setConsent] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const needsConsent = conn.connector === 'mailchimp';
  const items = list.data?.items ?? [];

  const send = async () => {
    setBusy(true);
    const r = await apiSend(HUB.outreach(conn.id), 'POST', {
      prospectIds: picked,
      confirm: true,
      ...(needsConsent ? { consentConfirmed: consent } : {}),
    });
    setBusy(false);
    if (r.error) return toast(r.error.message || t('v2.na.error', { code: r.error.code }));
    setPicked([]);
    setConsent(false);
    toast(t('hub.outreach.done', { name }));
    onQueued();
  };

  return (
    <Panel aria-labelledby="h-out">
      <PanelHeader>
        <div className="min-w-0 flex-1">
          <PanelTitle id="h-out">{t('hub.outreach.title', { name })}</PanelTitle>
          <p className="text-label-12 font-normal text-ink-3">{t('hub.rules.outreach')}</p>
        </div>
      </PanelHeader>
      <Gate
        bare
        rows={3}
        loading={list.loading}
        error={list.error}
        unavailable={list.unavailable}
        reload={list.reload}
      >
        {items.length === 0 ? (
          <p className="px-4 py-4 text-copy-14 text-ink-3">{t('hub.outreach.empty')}</p>
        ) : (
          <div className="grid gap-3 px-4 py-4">
            <ul
              className="max-h-72 overflow-y-auto rounded-md border border-line"
              aria-label={t('hub.outreach.list')}
            >
              {items.map((p) => (
                <li key={p.id} className="border-b border-line last:border-0">
                  <Label className="flex min-h-11 items-center gap-3 px-3 font-normal">
                    <Checkbox
                      checked={picked.includes(p.id)}
                      disabled={!picked.includes(p.id) && picked.length >= 50}
                      onCheckedChange={(on) =>
                        setPicked((s) => (on === true ? [...s, p.id] : s.filter((x) => x !== p.id)))
                      }
                    />
                    <span className="truncate font-medium">{p.displayName}</span>
                    <span className="truncate text-ink-3">{p.city}</span>
                  </Label>
                </li>
              ))}
            </ul>
            {needsConsent ? (
              <Label className="flex items-start gap-3 rounded-md border border-line bg-warn-soft p-3 font-normal">
                <Checkbox
                  className="mt-0.5"
                  checked={consent}
                  onCheckedChange={(on) => setConsent(on === true)}
                />
                <span>{t('hub.outreach.consent')}</span>
              </Label>
            ) : null}
            <Button
              variant="primary"
              className="justify-self-start max-sm:h-11"
              disabled={busy || picked.length === 0 || (needsConsent && !consent)}
              onClick={() => void send()}
            >
              <Send aria-hidden strokeWidth={1.75} />
              {t('hub.outreach.send', { n: picked.length })}
            </Button>
          </div>
        )}
      </Gate>
    </Panel>
  );
}
