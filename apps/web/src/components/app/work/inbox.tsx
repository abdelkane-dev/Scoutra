'use client';
import * as React from 'react';
import { Mail, Phone, MessageCircle, ArrowLeft, Copy, Send } from 'lucide-react';
import { Button, CountryCode, EmptyState, Label, Textarea, cn, toast } from '@scoutra/ui';
import { useFormat, useT } from '@/lib/i18n/client';
import { apiSend } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import { ProspectPanel } from '../prospect-panel';
import { usePerm } from '../app-provider';
import { Loading, dt, err } from './shared';

/* ---------------- Messages (boîte unifiée) ---------------- */
interface Thread {
  prospectId: string;
  prospectName: string;
  countryCode: string | null;
  channel: string;
  lastAt: string;
  subject: string | null;
  preview: string;
  awaitingAction: boolean;
  items: {
    from: 'me' | 'them';
    kind: 'draft' | 'sent' | 'reply';
    body: string;
    subject: string | null;
    channel: string;
    status?: string;
    messageId?: string;
    at: string;
  }[];
}
const chIcon: Record<string, typeof Mail> = { email: Mail, whatsapp: MessageCircle, phone: Phone };
export function InboxView() {
  const t = useT();
  const fmt = useFormat();
  const { can } = usePerm();
  const [folder, setFolder] = React.useState<'all' | 'to_send' | 'sent_manually' | 'replied'>(
    'all',
  );
  const threads = useApi<{ items: Thread[] }>(
    `/api/inbox/threads?limit=50${folder === 'all' ? '' : `&status=${folder}`}`,
  );
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [reply, setReply] = React.useState('');
  const [panel, setPanel] = React.useState<string | null>(null);
  const list = threads.data?.items ?? [];
  const active = list.find((x) => x.prospectId === activeId) ?? list[0] ?? null;
  const draft = active?.items.find((i) => i.kind === 'draft' && i.messageId);
  const sent = active?.items.filter((i) => i.kind === 'sent' && i.messageId).at(-1);
  const msgPatch = async (id: string, body: Record<string, unknown>, ok: string) => {
    const r = await apiSend(`/api/messages/${id}`, 'PATCH', body);
    if (r.error) return err(t, r.error);
    toast(ok);
    threads.reload();
  };
  const folders = [
    ['all', t('work.inbox.fAll')],
    ['to_send', t('crm.msgStatus.to_send')],
    ['sent_manually', t('crm.msgStatus.sent_manually')],
    ['replied', t('crm.msgStatus.replied')],
  ] as const;
  return (
    <div className="grid min-h-[560px] overflow-hidden rounded-lg border border-line bg-surface lg:grid-cols-[180px_320px_minmax(0,1fr)]">
      <nav
        aria-label={t('work.inbox.folders')}
        className={cn(
          'border-line p-2 max-lg:flex max-lg:gap-1 max-lg:overflow-x-auto max-lg:border-b lg:border-r',
          mobileOpen && 'max-lg:hidden',
        )}
      >
        {folders.map(([k, label]) => (
          <button
            key={k}
            type="button"
            aria-pressed={folder === k}
            onClick={() => setFolder(k)}
            className="flex h-8 w-full shrink-0 items-center gap-2 rounded-sm px-2 text-left text-label-14 text-ink-2 hover:bg-hover aria-pressed:bg-sunken aria-pressed:text-ink max-lg:h-10 max-lg:w-auto"
          >
            <span className="whitespace-nowrap">{label}</span>
          </button>
        ))}
      </nav>
      {threads.loading || threads.error ? (
        <div className="lg:col-span-2">
          <Loading error={threads.error} reload={threads.reload} />
        </div>
      ) : list.length === 0 ? (
        <div className="lg:col-span-2">
          <EmptyState art="inbox" title={t('crm.empty.inbox')}>
            {t('crm.empty.inboxBody')}
          </EmptyState>
        </div>
      ) : (
        <>
          <ul
            className={cn(
              'divide-y divide-line border-line lg:border-r',
              mobileOpen && 'max-lg:hidden',
            )}
          >
            {list.map((th) => {
              const Icon = chIcon[th.channel] ?? Mail;
              return (
                <li key={th.prospectId}>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveId(th.prospectId);
                      setMobileOpen(true);
                    }}
                    aria-current={active?.prospectId === th.prospectId ? 'true' : undefined}
                    className="grid w-full gap-0.5 px-4 py-3 text-left hover:bg-canvas aria-[current=true]:bg-accent-soft aria-[current=true]:shadow-[inset_2px_0_0_var(--accent)]"
                  >
                    <span className="flex items-center gap-2">
                      {th.awaitingAction ? (
                        <i className="size-1.5 rounded-full bg-accent" aria-hidden />
                      ) : null}
                      <b className="truncate text-label-14 font-semibold">{th.prospectName}</b>
                      <span className="ml-auto flex items-center gap-1.5 text-label-12 font-normal text-ink-3">
                        <Icon className="size-3.5" strokeWidth={1.75} aria-hidden />
                        {dt(fmt.tag, th.lastAt)}
                      </span>
                    </span>
                    {th.subject ? (
                      <span className="truncate text-label-13 font-normal">{th.subject}</span>
                    ) : null}
                    <span className="line-clamp-2 text-label-12 font-normal text-ink-3">
                      {th.preview}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <section
            aria-label={active?.prospectName ?? t('work.inbox.select')}
            className={cn('flex min-w-0 flex-col', !mobileOpen && 'max-lg:hidden')}
          >
            {active ? (
              <>
                <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
                  <Button
                    size="icon"
                    variant="ghost"
                    className="lg:hidden"
                    aria-label={t('work.inbox.back')}
                    onClick={() => setMobileOpen(false)}
                  >
                    <ArrowLeft aria-hidden strokeWidth={1.75} />
                  </Button>
                  <button
                    type="button"
                    onClick={() => setPanel(active.prospectId)}
                    className="min-w-0 flex-1 truncate text-left text-label-14 font-semibold hover:underline"
                  >
                    {active.prospectName}
                  </button>
                  {active.countryCode ? <CountryCode code={active.countryCode} /> : null}
                </header>
                <ol className="grid flex-1 content-start gap-3 overflow-y-auto px-4 py-4">
                  {active.items
                    .filter((i) => i.kind !== 'draft')
                    .map((m, i) => (
                      <li
                        key={i}
                        className={cn(
                          'max-w-[78%] rounded-md px-3 py-2.5 text-copy-14',
                          m.from === 'me'
                            ? 'justify-self-end bg-ink text-surface'
                            : 'border border-line bg-surface',
                        )}
                      >
                        <p
                          className={cn(
                            'mb-1 text-label-12',
                            m.from === 'me' ? 'text-surface/70' : 'text-ink-3',
                          )}
                        >
                          {m.from === 'me' ? t('work.inbox.me') : active.prospectName},{' '}
                          {dt(fmt.tag, m.at)}
                        </p>
                        <p className="whitespace-pre-line">{m.body}</p>
                      </li>
                    ))}
                </ol>
                {can('message:write') && draft?.messageId ? (
                  <div className="grid gap-2 border-t border-line bg-canvas p-3">
                    <p className="text-label-12 text-ink-3">{t('work.inbox.draft')}</p>
                    {draft.subject ? (
                      <p className="text-label-14 font-semibold">{draft.subject}</p>
                    ) : null}
                    <p className="whitespace-pre-line rounded-md border border-line bg-surface px-3 py-2 text-copy-14">
                      {draft.body}
                    </p>
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        onClick={async () => {
                          await navigator.clipboard.writeText(
                            `${draft.subject ?? ''}\n\n${draft.body}`.trim(),
                          );
                          void msgPatch(
                            draft.messageId!,
                            { status: 'copied' },
                            t('app.prospect.messageCopied'),
                          );
                        }}
                      >
                        <Copy aria-hidden strokeWidth={1.75} />
                        {t('crm.copyAndMark')}
                      </Button>
                      <Button
                        variant="primary"
                        onClick={() =>
                          void msgPatch(
                            draft.messageId!,
                            { status: 'sent_manually' },
                            t('crm.msgStatus.sent_manually'),
                          )
                        }
                      >
                        <Send aria-hidden strokeWidth={1.75} />
                        {t('crm.markSent')}
                      </Button>
                    </div>
                  </div>
                ) : can('message:write') && sent?.messageId && sent.status !== 'replied' ? (
                  <form
                    className="grid gap-2 border-t border-line bg-canvas p-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void msgPatch(
                        sent.messageId!,
                        { status: 'replied', replyText: reply },
                        t('crm.msgStatus.replied'),
                      );
                      setReply('');
                    }}
                  >
                    <Label htmlFor="ib-reply">{t('crm.replyText')}</Label>
                    <Textarea
                      id="ib-reply"
                      rows={3}
                      value={reply}
                      onChange={(e) => setReply(e.target.value)}
                      required
                    />
                    <Button type="submit" className="justify-self-end">
                      {t('crm.logReply')}
                    </Button>
                  </form>
                ) : null}
              </>
            ) : null}
          </section>
        </>
      )}
      <ProspectPanel id={panel} onClose={() => setPanel(null)} onChanged={threads.reload} />
    </div>
  );
}
