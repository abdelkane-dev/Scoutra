'use client';
import * as React from 'react';
import Link from 'next/link';
import { Bell } from 'lucide-react';
import { Button, Popover, PopoverContent, PopoverTrigger, cn } from '@scoutra/ui';
import { useFormat, useT } from '@/lib/i18n/client';
import { apiSend } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import { safeHref } from '@/lib/safe-url';

interface Notif {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  read: boolean;
  at: string;
}

/** Cloche des notifications (GET /api/notifications, POST /api/notifications/read). */
export function Notifications() {
  const t = useT();
  const fmt = useFormat();
  const n = useApi<{ unread: number; items: Notif[] }>('/api/notifications');
  React.useEffect(() => {
    const id = window.setInterval(n.reload, 60_000);
    return () => window.clearInterval(id);
  }, [n.reload]);
  const unread = n.data?.unread ?? 0;
  // Lien interne (chemin) ou externe http(s) uniquement.
  const href = (l: string | null) =>
    l && l.startsWith('/') && !l.startsWith('//') ? l : safeHref(l);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          size="icon"
          variant="ghost"
          aria-label={`${t('crm.notifications')}${unread ? ` (${unread})` : ''}`}
          className="relative shrink-0"
        >
          <Bell aria-hidden strokeWidth={1.75} />
          {unread ? (
            <span className="absolute right-1 top-1 min-w-4 rounded-full bg-accent px-1 text-[10px] font-semibold leading-4 text-on-accent tnum">
              {unread}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0">
        <div className="flex items-center justify-between border-b border-line px-3 py-2">
          <p className="text-label-14 font-semibold">{t('crm.notifications')}</p>
          {unread ? (
            <button
              type="button"
              className="text-label-12 text-accent-text hover:underline"
              onClick={async () => {
                await apiSend('/api/notifications/read', 'POST', {});
                n.reload();
              }}
            >
              {t('crm.markAllRead')}
            </button>
          ) : null}
        </div>
        {!n.data?.items.length ? (
          <p className="px-3 py-6 text-copy-14 text-ink-3">{t('crm.noNotifications')}</p>
        ) : (
          <ul className="max-h-80 divide-y divide-line overflow-y-auto">
            {n.data.items.map((x) => {
              const h = href(x.link);
              const body = (
                <>
                  <p className={cn('text-label-14', !x.read && 'font-semibold')}>{x.title}</p>
                  {x.body ? <p className="text-label-12 font-normal text-ink-2">{x.body}</p> : null}
                  <p className="text-label-12 font-normal text-ink-3">
                    {new Date(x.at).toLocaleString(fmt.tag, {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </p>
                </>
              );
              return (
                <li key={x.id} className={cn('px-3 py-2.5', !x.read && 'bg-accent-soft/50')}>
                  {h ? (
                    <Link href={h} className="block hover:underline">
                      {body}
                    </Link>
                  ) : (
                    body
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
