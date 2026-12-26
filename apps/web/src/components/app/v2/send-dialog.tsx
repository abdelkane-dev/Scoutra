'use client';
import * as React from 'react';
import Link from 'next/link';
import { ShieldAlert } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Skeleton,
  Textarea,
  buttonVariants,
  toast,
} from '@scoutra/ui';
import { apiSend } from '@/lib/api';
import { useT } from '@/lib/i18n/client';
import { V2, useV2, type Mailbox, type SendCheck } from '@/lib/v2-api';

/**
 * Envoi d'un message validé, un par un, depuis la boîte de l'utilisateur (décision du 26/12/2026).
 * Le serveur revérifie tout ; l'interface montre d'abord le verdict du garde-fou pays, le compteur
 * du jour, puis un aperçu modifiable et un bouton « Envoyer » explicite.
 */
export function SendDialog({
  open,
  onOpenChange,
  prospectId,
  subject: initialSubject,
  body: initialBody,
  onSent,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  prospectId: string;
  subject?: string | null;
  body: string;
  onSent?: () => void;
}) {
  const t = useT();
  const boxes = useV2<{ items: Mailbox[] }>(open ? V2.mailboxes : null);
  const [check, setCheck] = React.useState<SendCheck | null>(null);
  const [checking, setChecking] = React.useState(false);
  const [subject, setSubject] = React.useState(initialSubject ?? '');
  const [body, setBody] = React.useState(initialBody);
  const [busy, setBusy] = React.useState(false);
  const [mailboxId, setMailboxId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setSubject(initialSubject ?? '');
    setBody(initialBody);
    setCheck(null);
    setChecking(true);
    void apiSend<SendCheck>(V2.sendCheck, 'POST', { prospectId, channel: 'email' }).then((r) => {
      setChecking(false);
      setCheck(
        r.data ??
          (r.error && r.error.status !== 404
            ? { allowed: false, reason: r.error.message || r.error.code }
            : null),
      );
    });
  }, [open, prospectId, initialSubject, initialBody]);

  const connected = (boxes.data?.items ?? []).filter((b) => b.status === 'connected');
  const box = connected.find((b) => b.id === mailboxId) ?? connected[0] ?? null;
  const atLimit = !!box && box.sentToday >= box.dailyLimit;

  const send = async () => {
    if (!box) return;
    setBusy(true);
    const r = await apiSend(V2.send, 'POST', {
      prospectId,
      mailboxId: box.id,
      subject,
      body,
    });
    setBusy(false);
    if (r.error) {
      toast(r.error.message || t('v2.mail.blocked'));
      return;
    }
    toast(t('v2.mail.sent'));
    onOpenChange(false);
    onSent?.();
  };

  const blocked = check && !check.allowed && check.reason !== 'no_mailbox';
  const REASONS = [
    'opposition',
    'individual_without_consent',
    'channel_not_allowed',
    'no_email',
    'no_mailbox',
    'not_approved',
  ] as const;
  const reasonLabel = (r?: string | null) => {
    const k = REASONS.find((x) => x === r);
    return k ? t(`v2.mail.reasons.${k}`) : (r ?? '—');
  };
  const unavailable = boxes.unavailable;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('v2.mail.previewTitle')}</DialogTitle>
          <DialogDescription>{t('v2.mail.scopes')}</DialogDescription>
        </DialogHeader>
        {boxes.loading || checking ? (
          <div className="grid gap-2 py-2" aria-busy="true">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : unavailable ? (
          <p className="rounded-md border border-dashed border-line-strong px-3 py-3 text-copy-14 text-ink-2">
            {t('v2.na.body')}
          </p>
        ) : blocked ? (
          <div
            role="alert"
            className="flex gap-3 rounded-md border border-bad/40 bg-bad-soft px-3 py-3"
          >
            <ShieldAlert
              className="mt-0.5 size-5 shrink-0 text-bad"
              strokeWidth={1.75}
              aria-hidden
            />
            <div>
              <p className="text-label-14 font-semibold text-bad">{t('v2.mail.blocked')}</p>
              <p className="text-copy-14 text-ink-2">
                {t('v2.mail.blockedBody', { reason: reasonLabel(check?.reason) })}
              </p>
            </div>
          </div>
        ) : !box ? (
          <div className="grid gap-3 rounded-md border border-dashed border-line-strong px-3 py-3">
            <p className="text-copy-14 text-ink-2">{t('v2.mail.noMailbox')}</p>
            <Link href="/integrations#boites" className={buttonVariants({ variant: 'secondary' })}>
              {t('v2.mail.connectGmail')}
            </Link>
          </div>
        ) : (
          <div className="grid gap-3">
            <dl className="grid grid-cols-[64px_minmax(0,1fr)] gap-x-3 gap-y-1 text-copy-14">
              <dt className="text-ink-3">{t('v2.mail.from')}</dt>
              <dd className="min-w-0 truncate">
                {connected.length > 1 ? (
                  <select
                    aria-label={t('v2.mail.from')}
                    className="h-8 rounded-md border border-line-strong bg-surface px-2 text-copy-14"
                    value={box.id}
                    onChange={(e) => setMailboxId(e.target.value)}
                  >
                    {connected.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.email}
                      </option>
                    ))}
                  </select>
                ) : (
                  box.email
                )}
              </dd>
              <dt className="text-ink-3">{t('v2.mail.to')}</dt>
              <dd className="min-w-0 truncate">{check?.to ?? t('v2.mail.noAddress')}</dd>
            </dl>
            <Field id="send-subject" label={t('v2.mail.subject')}>
              <Input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} />
            </Field>
            <Field id="send-body" label={t('v2.mail.body')} hint={t('v2.mail.footer')}>
              <Textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={8}
                maxLength={5000}
              />
            </Field>
            <p className="text-label-12 font-normal text-ink-3 tnum">
              {atLimit
                ? t('v2.mail.limitReached')
                : t('v2.mail.counter', { sent: box.sentToday, limit: box.dailyLimit })}
            </p>
          </div>
        )}
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t('v2.mail.cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={() => void send()}
            disabled={
              busy || !box || !!blocked || atLimit || !check?.to || !body.trim() || unavailable
            }
          >
            {busy ? t('v2.mail.sending') : t('v2.mail.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
