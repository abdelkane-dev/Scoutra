'use client';
import * as React from 'react';
import { Mail, ShieldCheck, TriangleAlert } from 'lucide-react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  Panel,
  PanelHeader,
  PanelTitle,
  Status,
  toast,
} from '@scoutra/ui';
import { apiSend } from '@/lib/api';
import { useT } from '@/lib/i18n/client';
import { safeHref } from '@/lib/safe-url';
import { V2, type useV2, type Mailbox } from '@/lib/v2-api';
import { usePerm } from '../app-provider';
import { Confirm } from '../v2/shared';

export function Mailboxes({
  boxes,
}: {
  boxes: ReturnType<typeof useV2<{ items: Mailbox[]; providers?: string[] }>>;
}) {
  const t = useT();
  const { can } = usePerm();
  const [del, setDel] = React.useState<Mailbox | null>(null);
  const [busy, setBusy] = React.useState(false);
  // Microsoft ne révoque pas le jeton : on garde le rappel à l'écran après la déconnexion.
  const [msRemoved, setMsRemoved] = React.useState<string | null>(null);
  const [sheetFor, setSheetFor] = React.useState<Mailbox | null>(null);
  const [sheetName, setSheetName] = React.useState('');
  const [sheetUrl, setSheetUrl] = React.useState<{ url: string; rows: number } | null>(null);
  // Retour de l'écran de consentement : /integrations?mailbox=connected|refused|error
  React.useEffect(() => {
    const v = new URLSearchParams(window.location.search).get('mailbox');
    if (v === 'connected' || v === 'refused' || v === 'error') {
      toast(t(`v2.mail.returned.${v}`));
      window.history.replaceState(null, '', window.location.pathname + '#boites');
    }
  }, [t]);
  if (boxes.unavailable || boxes.loading) return null;
  const providers = boxes.data?.providers ?? [];
  const exportSheet = async () => {
    if (!sheetFor) return;
    setBusy(true);
    const r = await apiSend<{ url: string; rows: number }>(V2.sheetsExport, 'POST', {
      mailboxId: sheetFor.id,
      name: sheetName.trim(),
    });
    setBusy(false);
    if (r.error) return toast(r.error.message || t('v2.na.error', { code: r.error.code }));
    const url = safeHref(r.data.url);
    setSheetUrl(url?.startsWith('https://') ? { url, rows: r.data.rows } : null);
    toast(t('v2.mail.sheetsDone', { rows: r.data.rows }));
  };
  const connect = async (provider: 'google' | 'microsoft') => {
    setBusy(true);
    const r = await apiSend<{ url: string }>(V2.mailboxConnect(provider), 'POST', {});
    setBusy(false);
    const href = r.data ? safeHref(r.data.url) : null;
    // Écran de consentement du fournisseur : HTTPS uniquement.
    const url = href?.startsWith('https://') ? href : null;
    if (!url) return toast(r.error?.message || t('v2.na.error', { code: r.error?.code ?? 'url' }));
    // Redirection vers l'écran de consentement du fournisseur (adresse https validée).
    window.location.assign(url);
  };
  const remove = async (b: Mailbox) => {
    setDel(null);
    const r = await apiSend(V2.mailbox(b.id), 'DELETE');
    if (r.error) return toast(r.error.message || t('v2.na.error', { code: r.error.code }));
    toast(t('v2.mail.disconnected'));
    if (b.provider === 'microsoft') setMsRemoved(b.email);
    boxes.reload();
  };
  const items = boxes.data?.items ?? [];
  const canManage = can('integration:manage') || can('message:write');
  return (
    <Panel id="boites" aria-labelledby="h-boxes" className="scroll-mt-4">
      <PanelHeader>
        <Mail className="size-4 text-ink-3" strokeWidth={1.75} aria-hidden />
        <div className="min-w-0 flex-1">
          <PanelTitle id="h-boxes">{t('v2.mail.title')}</PanelTitle>
          <p className="text-label-12 font-normal text-ink-3">{t('v2.mail.lede')}</p>
        </div>
        {canManage ? (
          <span className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void connect('google')}
            >
              {t('v2.mail.connectGmail')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void connect('microsoft')}
            >
              {t('v2.mail.connectOutlook')}
            </Button>
          </span>
        ) : null}
      </PanelHeader>
      {msRemoved ? (
        <div role="status" className="flex gap-3 border-b border-line bg-warn-soft px-4 py-3">
          <TriangleAlert
            className="mt-0.5 size-4 shrink-0 text-warn"
            strokeWidth={1.75}
            aria-hidden
          />
          <p className="text-copy-14">
            {t('v2.mail.microsoftRemoved', { email: msRemoved })}{' '}
            <a
              href="https://account.live.com/consent/Manage"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-accent-text underline underline-offset-2"
            >
              {t('v2.mail.microsoftManage')}
            </a>
          </p>
        </div>
      ) : null}
      {items.length === 0 ? (
        <EmptyState art="inbox" title={t('v2.mail.none')}>
          {providers.length ? t('v2.mail.noneBody') : t('v2.mail.notConfigured')}
        </EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((b) => {
            const missing = b.dns
              ? (['spf', 'dkim', 'dmarc'] as const).filter((k) => !b.dns![k])
              : [];
            return (
              <li
                key={b.id}
                className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
              >
                <div className="grid gap-1">
                  <p className="flex flex-wrap items-center gap-2 text-label-14 font-medium">
                    {b.email}
                    <Badge tone="outline">{b.provider === 'google' ? 'Gmail' : 'Outlook'}</Badge>
                    <Status tone={b.status === 'connected' ? 'ok' : 'warn'} soft>
                      {b.status === 'connected' ? t('v2.mail.connected') : t('v2.mail.expired')}
                    </Status>
                  </p>
                  <p className="flex flex-wrap gap-x-4 text-label-12 font-normal text-ink-3 tnum">
                    <span>{t('v2.mail.counter', { sent: b.sentToday, limit: b.dailyLimit })}</span>
                    {b.dns ? (
                      missing.length === 0 ? (
                        <span className="inline-flex items-center gap-1 text-ok">
                          <ShieldCheck className="size-3.5" strokeWidth={1.75} aria-hidden />
                          {t('v2.mail.dnsOk')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-warn">
                          <TriangleAlert className="size-3.5" strokeWidth={1.75} aria-hidden />
                          {t('v2.mail.dnsMissing', {
                            records: missing.map((m) => m.toUpperCase()).join(', '),
                          })}
                        </span>
                      )
                    ) : null}
                  </p>
                </div>
                {canManage ? (
                  <span className="flex gap-1.5">
                    {b.canExportSheets ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setSheetFor(b);
                          setSheetUrl(null);
                        }}
                      >
                        {t('v2.mail.sheets')}
                      </Button>
                    ) : null}
                    {b.status === 'expired' ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void connect(b.provider)}
                      >
                        {t('v2.mail.reconnect')}
                      </Button>
                    ) : null}
                    <Button size="sm" variant="ghost" onClick={() => setDel(b)}>
                      {t('v2.mail.disconnect')}
                    </Button>
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <p className="border-t border-line px-4 py-2.5 text-label-12 font-normal text-ink-3">
        {t('v2.mail.scopes')}
      </p>
      <Dialog open={!!sheetFor} onOpenChange={(o) => !o && setSheetFor(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('v2.mail.sheets')}</DialogTitle>
            <DialogDescription>{t('v2.mail.sheetsHint')}</DialogDescription>
          </DialogHeader>
          {sheetUrl ? (
            <p className="text-copy-14">
              {t('v2.mail.sheetsDone', { rows: sheetUrl.rows })} ·{' '}
              <a
                href={sheetUrl.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-accent-text underline underline-offset-2"
              >
                {t('v2.mail.sheetsOpen')}
              </a>
            </p>
          ) : (
            <Field id="sheet-name" label={t('v2.mail.sheetsName')}>
              <Input
                maxLength={100}
                value={sheetName}
                onChange={(e) => setSheetName(e.target.value)}
              />
            </Field>
          )}
          <DialogFooter>
            <Button variant="secondary" onClick={() => setSheetFor(null)}>
              {t('v2.today.cancel')}
            </Button>
            {!sheetUrl ? (
              <Button
                variant="primary"
                disabled={busy || !sheetName.trim()}
                onClick={() => void exportSheet()}
              >
                {t('v2.mail.sheets')}
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Confirm
        open={!!del}
        onOpenChange={(o) => !o && setDel(null)}
        title={t('v2.mail.disconnect')}
        body={t(
          del?.provider === 'microsoft'
            ? 'v2.mail.disconnectConfirmMicrosoft'
            : 'v2.mail.disconnectConfirmGoogle',
          { email: del?.email ?? '' },
        )}
        confirm={t('v2.mail.disconnect')}
        cancel={t('v2.today.cancel')}
        danger
        onConfirm={() => del && void remove(del)}
      />
    </Panel>
  );
}
