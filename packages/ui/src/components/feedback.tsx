import * as React from 'react';
import { cn } from '../lib/cn';

export type EmptyArt =
  | 'trace'
  | 'search'
  | 'list'
  | 'chart'
  | 'inbox'
  | 'calendar'
  | 'flow'
  | 'shield'
  | 'team'
  | 'plug'
  | 'none';

/** Glyphe propre à chaque illustration, posé dans le dernier repère de la trace. */
function ArtGlyph({ art }: { art: EmptyArt }) {
  const c = {
    stroke: 'currentColor',
    strokeWidth: 1.5,
    fill: 'none',
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  switch (art) {
    case 'search':
      return (
        <g {...c}>
          <circle cx="126" cy="30" r="7" />
          <path d="m131 35 5 5" />
        </g>
      );
    case 'list':
      return <path {...c} d="M118 25h18M118 31h18M118 37h11" />;
    case 'chart':
      return <path {...c} d="M118 40V31M124 40V24M130 40V33M136 40V27" />;
    case 'inbox':
      return <path {...c} d="M117 24h20v16h-20zM117 33h6l2 3h4l2-3h6" />;
    case 'calendar':
      return <path {...c} d="M117 25h20v15h-20zM117 30h20M122 22v5M132 22v5" />;
    case 'flow':
      return (
        <g {...c}>
          <circle cx="120" cy="26" r="3" />
          <circle cx="134" cy="38" r="3" />
          <path d="M123 26h5a3 3 0 0 1 3 3v6" />
        </g>
      );
    case 'shield':
      return <path {...c} d="M127 22l9 3v6c0 5-4 8-9 10-5-2-9-5-9-10v-6zM123 31l3 3 5-5" />;
    case 'team':
      return (
        <g {...c}>
          <circle cx="123" cy="28" r="3.5" />
          <circle cx="132" cy="29" r="3" />
          <path d="M116 40c1-4 4-6 7-6s6 2 7 6M130 35c3 0 5 2 6 5" />
        </g>
      );
    case 'plug':
      return <path {...c} d="M122 22v6M132 22v6M119 28h16v4a8 8 0 0 1-16 0zM127 40v3" />;
    default:
      return <circle cx="127" cy="31" r="4" fill="var(--accent)" stroke="none" />;
  }
}

/** Illustration sobre « trace » : trois repères reliés par l'itinéraire pointillé, le dernier porte le sujet. */
export function EmptyIllustration({
  art = 'trace',
  className,
}: {
  art?: EmptyArt;
  className?: string;
}) {
  if (art === 'none') return null;
  return (
    <svg
      viewBox="0 0 152 62"
      className={cn('h-[62px] w-[152px] text-ink-3', className)}
      aria-hidden
    >
      <path
        d="M14 46h34a12 12 0 0 0 12-12v-3a12 12 0 0 1 12-12h28"
        fill="none"
        stroke="var(--line-strong)"
        strokeWidth="1.5"
        strokeDasharray="2 4"
        strokeLinecap="round"
      />
      <circle
        cx="14"
        cy="46"
        r="5"
        fill="var(--surface)"
        stroke="var(--line-strong)"
        strokeWidth="1.5"
      />
      <circle cx="60" cy="32" r="3.5" fill="var(--line-strong)" />
      <rect
        x="106"
        y="9"
        width="42"
        height="44"
        rx="12"
        fill="var(--surface)"
        stroke="var(--line)"
        strokeWidth="1.5"
      />
      <rect x="106" y="9" width="42" height="44" rx="12" fill="var(--canvas)" opacity="0.6" />
      <ArtGlyph art={art} />
      <circle
        cx="146"
        cy="11"
        r="4.5"
        fill="var(--accent)"
        stroke="var(--surface)"
        strokeWidth="2"
      />
    </svg>
  );
}

/** État vide : illustration « trace », titre, phrase qui dit quoi faire, et l'action pour commencer. */
export function EmptyState({
  title,
  children,
  action,
  icon,
  art,
  className,
}: {
  title: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  /** Ancienne API : une icône remplace l'illustration. */
  icon?: React.ReactNode;
  art?: EmptyArt;
  className?: string;
}) {
  return (
    <div className={cn('grid justify-items-start gap-2 px-5 py-10 sm:px-8', className)}>
      {icon ? (
        <div className="mb-1 text-ink-3 [&_svg]:size-5">{icon}</div>
      ) : (
        <EmptyIllustration art={art} className="mb-3" />
      )}
      <p className="t-heading-16">{title}</p>
      {children ? <p className="max-w-[56ch] text-copy-14 text-ink-2">{children}</p> : null}
      {action ? <div className="mt-3 flex flex-wrap gap-2">{action}</div> : null}
    </div>
  );
}

/** Squelette de chargement : bloc gris immobile (pas de scintillement animé). */
export function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return <div aria-hidden className={cn('rounded-xs bg-sunken', className)} {...props} />;
}

export function SkeletonRows({ rows = 6, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn('divide-y divide-line', className)} role="status" aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-11 items-center gap-4 px-4">
          <Skeleton className="size-4" />
          <Skeleton className="h-3 w-40" />
          <Skeleton className="h-3 w-24" />
          <Skeleton className="ml-auto h-3 w-12" />
        </div>
      ))}
    </div>
  );
}

export function Separator({ className, vertical }: { className?: string; vertical?: boolean }) {
  return (
    <div
      role="separator"
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      className={cn(vertical ? 'h-5 w-px bg-line' : 'h-px w-full bg-line', className)}
    />
  );
}

/** Panneau de l'app : bordure, pas d'ombre (rayon 10). */
export function Panel({ className, ...props }: React.ComponentProps<'section'>) {
  return (
    <section
      className={cn('min-w-0 rounded-lg border border-line bg-surface', className)}
      {...props}
    />
  );
}
export function PanelHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'flex min-h-[52px] flex-wrap items-center gap-2.5 border-b border-line px-4 py-2.5',
        className,
      )}
      {...props}
    />
  );
}
export function PanelTitle({ className, ...props }: React.ComponentProps<'h2'>) {
  return <h2 className={cn('text-[14.5px] font-semibold leading-5', className)} {...props} />;
}
