import * as React from 'react';
import { cn } from '../lib/cn';

export const fieldBase =
  'w-full min-w-0 rounded-md border border-line-strong bg-surface text-copy-14 text-ink shadow-[0_1px_1px_rgba(0,0,0,0.03)] placeholder:text-ink-3 outline-none transition-[border-color,box-shadow] duration-[120ms] hover:border-ink-3/60 focus-visible:border-ink-3 focus-visible:ring-4 focus-visible:ring-accent-soft disabled:cursor-not-allowed disabled:bg-sunken disabled:text-ink-3 aria-[invalid=true]:border-bad';

export function Input({ className, type = 'text', ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      data-slot="input"
      type={type}
      className={cn(fieldBase, 'h-9 px-3 max-sm:h-11', className)}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(fieldBase, 'min-h-20 px-3 py-2 leading-[22px]', className)}
      {...props}
    />
  );
}
