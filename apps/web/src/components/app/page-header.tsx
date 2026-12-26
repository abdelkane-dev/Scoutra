import Link from 'next/link';
import { ChevronRight, FlaskConical } from 'lucide-react';
import { Tooltip, cn } from '@scoutra/ui';

export interface Crumb {
  label: string;
  href?: string;
}

/** En-tête de page : fil d'Ariane, titre, méta, actions à droite, et zone d'onglets en dessous. */
export function PageHeader({
  crumbs,
  title,
  meta,
  actions,
  tabs,
  demo,
  demoLabel,
  demoHint,
  breadcrumbLabel,
  className,
}: {
  crumbs: Crumb[];
  title: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  tabs?: React.ReactNode;
  demo?: boolean;
  demoLabel?: string;
  demoHint?: string;
  breadcrumbLabel: string;
  className?: string;
}) {
  // Le nom de l'organisation est déjà dans le panneau : le fil d'Ariane ne garde que le chemin utile.
  const path = crumbs.slice(1, -1);
  return (
    <header className={cn('bg-canvas', className)}>
      <div className="px-4 pt-5 sm:px-8 sm:pt-7">
        <div className="flex min-h-5 items-center gap-3">
          <nav aria-label={breadcrumbLabel} className="min-w-0 flex-1">
            <ol className="flex min-w-0 items-center gap-1 text-label-12 font-normal text-ink-3">
              {path.map((c, i) => (
                <li key={i} className="flex min-w-0 items-center gap-1">
                  {i > 0 ? (
                    <ChevronRight className="size-3 shrink-0" strokeWidth={2} aria-hidden />
                  ) : null}
                  {c.href ? (
                    <Link href={c.href} className="truncate hover:text-ink">
                      {c.label}
                    </Link>
                  ) : (
                    <span className="truncate">{c.label}</span>
                  )}
                </li>
              ))}
              <li className="sr-only" aria-current="page">
                {crumbs[crumbs.length - 1]?.label}
              </li>
            </ol>
          </nav>
          {demo ? (
            <Tooltip content={demoHint}>
              <span
                tabIndex={0}
                className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-xs border border-dashed border-line-strong px-1.5 text-label-12 text-ink-3"
              >
                <FlaskConical className="size-3.5" strokeWidth={1.75} aria-hidden />
                <span className="max-sm:sr-only">{demoLabel}</span>
              </span>
            </Tooltip>
          ) : null}
        </div>
        <div className="mt-1 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-5">
          <div className="min-w-0">
            <h1 className="t-title text-balance">{title}</h1>
            {meta ? <div className="mt-1 max-w-[72ch] text-copy-14 text-ink-3">{meta}</div> : null}
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      </div>
      {tabs ? <div className="px-4 sm:px-8">{tabs}</div> : null}
    </header>
  );
}

/** Zone de contenu sous l'en-tête. */
export function PageBody({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        'grid min-w-0 content-start gap-5 px-4 pb-8 pt-1 sm:px-8 [&>*]:min-w-0',
        className,
      )}
    >
      {children}
    </div>
  );
}
