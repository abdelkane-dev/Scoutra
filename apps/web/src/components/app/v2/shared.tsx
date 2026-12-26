'use client';
import * as React from 'react';
import Link from 'next/link';
import { Check, Copy } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Panel,
  SkeletonRows,
  cn,
  buttonVariants,
  toast,
  type EmptyArt,
} from '@scoutra/ui';
import type { ApiError } from '@/lib/api';
import { useT } from '@/lib/i18n/client';

/** Route pas encore déployée : on le dit, sans rien simuler. */
export function NotYet({ art = 'plug', className }: { art?: EmptyArt; className?: string }) {
  const t = useT();
  return (
    <EmptyState art={art} title={t('v2.na.title')} className={className}>
      {t('v2.na.body')}
    </EmptyState>
  );
}

/** Chargement, indisponible, erreur : les trois états avant les données. */
export function Gate({
  loading,
  error,
  unavailable,
  reload,
  art,
  rows = 5,
  bare,
  children,
}: {
  loading: boolean;
  error: ApiError | null;
  unavailable: boolean;
  reload: () => void;
  art?: EmptyArt;
  rows?: number;
  bare?: boolean;
  children: React.ReactNode;
}) {
  const t = useT();
  const wrap = (n: React.ReactNode) => (bare ? n : <Panel>{n}</Panel>);
  if (loading) return wrap(<SkeletonRows rows={rows} />);
  if (unavailable) return wrap(<NotYet art={art} />);
  if (error?.status === 403)
    return wrap(
      <EmptyState
        art="shield"
        title={error.message || t('v2.na.forbidden')}
        action={
          /two_factor|2fa/i.test(error.code) ? (
            <Link href="/settings/security" className={buttonVariants({ variant: 'secondary' })}>
              {t('v2.na.enable2fa')}
            </Link>
          ) : null
        }
      />,
    );
  if (error)
    return wrap(
      <EmptyState
        art="none"
        title={t('v2.na.error', { code: error.code })}
        action={
          <Button variant="secondary" onClick={reload}>
            {t('v2.na.retry')}
          </Button>
        }
      />,
    );
  return <>{children}</>;
}

/** Bouton copier : ne réaffiche jamais un secret, se contente de le copier. */
export function CopyButton({
  value,
  label,
  done,
  className,
  variant = 'secondary',
}: {
  value: string;
  label: string;
  done: string;
  className?: string;
  variant?: 'secondary' | 'ghost' | 'ink';
}) {
  const [ok, setOk] = React.useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant={variant}
      className={className}
      onClick={() => {
        void navigator.clipboard.writeText(value).then(
          () => {
            setOk(true);
            toast(done);
            window.setTimeout(() => setOk(false), 1600);
          },
          () => toast(label),
        );
      }}
    >
      {ok ? (
        <Check className="size-3.5" strokeWidth={2} aria-hidden />
      ) : (
        <Copy className="size-3.5" strokeWidth={1.75} aria-hidden />
      )}
      {label}
    </Button>
  );
}

/** Bloc de code en lecture : texte brut (jamais interprété comme HTML). */
export function Code({
  children,
  className,
  label,
}: {
  children: string;
  className?: string;
  label?: string;
}) {
  return (
    <pre
      aria-label={label}
      tabIndex={0}
      className={cn(
        'overflow-x-auto rounded-md border border-line bg-sunken px-3.5 py-3 font-mono text-[12.5px] leading-[1.6] text-ink',
        className,
      )}
    >
      <code>{children}</code>
    </pre>
  );
}

/** Confirmation explicite (révocation, arrêt, suppression). */
export function Confirm({
  open,
  onOpenChange,
  title,
  body,
  confirm,
  cancel,
  danger,
  onConfirm,
  busy,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  body?: string;
  confirm: string;
  cancel: string;
  danger?: boolean;
  onConfirm: () => void;
  busy?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {body ? <DialogDescription>{body}</DialogDescription> : null}
        </DialogHeader>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {cancel}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} disabled={busy}>
            {confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Date relative courte (« dans 3 h », « hier »). */
export function useRelative() {
  return React.useCallback((iso: string | null | undefined, tag: string) => {
    if (!iso) return '—';
    const d = new Date(iso).getTime();
    if (Number.isNaN(d)) return '—';
    const diff = (d - Date.now()) / 1000;
    const rtf = new Intl.RelativeTimeFormat(tag, { numeric: 'auto' });
    const abs = Math.abs(diff);
    if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
    if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
    return rtf.format(Math.round(diff / 86400), 'day');
  }, []);
}
