import { cn } from '@scoutra/ui';

/** Motif « trace » du logo (itinéraire + point) en icône monochrome : remplace toute icône « IA ». */
export function TraceIcon({
  className,
  strokeWidth = 1.75,
}: {
  className?: string;
  strokeWidth?: number;
}) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={cn('size-4', className)}>
      <path
        d="M3 19.5h9a3.75 3.75 0 0 0 0-7.5H9.5a3.75 3.75 0 0 1 0-7.5H16"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray="0.1 3.2"
      />
      <path d="M3 19.5h4" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" />
      <circle cx="19.25" cy="4.5" r="2.25" fill="currentColor" />
    </svg>
  );
}
