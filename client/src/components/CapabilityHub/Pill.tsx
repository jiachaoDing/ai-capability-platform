import type { ReactNode } from 'react';
import { cn } from '~/utils';

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'error';

const tones: Record<Tone, string> = {
  neutral: 'border-status-neutral-border bg-status-neutral-subtle text-status-neutral',
  info: 'border-status-info-border bg-status-info-subtle text-status-info',
  success: 'border-status-success-border bg-status-success-subtle text-status-success',
  warning: 'border-status-warning-border bg-status-warning-subtle text-status-warning',
  error: 'border-status-error-border bg-status-error-subtle text-status-error',
};

const dots: Record<Tone, string> = {
  neutral: 'bg-status-neutral',
  info: 'bg-status-info',
  success: 'bg-status-success',
  warning: 'bg-status-warning',
  error: 'bg-status-error',
};

/**
 * A read-only state label. `Tag` from `@librechat/client` is the removable chip for user input;
 * this is the quieter, non-interactive form the Hub uses for publication and connection state.
 */
export default function Pill({
  tone,
  children,
  role,
  className,
}: {
  tone: Tone;
  children: ReactNode;
  role?: 'status';
  className?: string;
}) {
  return (
    <span
      role={role}
      className={cn(
        'inline-flex h-6 max-w-full shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap',
        tones[tone],
        className,
      )}
    >
      <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', dots[tone])} />
      <span className="truncate">{children}</span>
    </span>
  );
}
