import type { ContributionStatus } from '@colectia/domain';
import { ContributionStatusLabel } from '@colectia/domain';

export function LogoMark({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const box = size === 'sm' ? 'w-9 h-9 rounded-md' : 'w-12 h-12 rounded-lg';
  return (
    <div className={`${box} bg-primary text-on-primary flex items-center justify-center shrink-0 shadow-sm`}>
      <svg width={size === 'sm' ? 20 : 26} height={size === 'sm' ? 20 : 26} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 3L4 7.5V16.5L12 21L20 16.5V7.5L12 3Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        <path d="M12 12L20 7.5M12 12V21M12 12L4 7.5" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

export function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <section className={`bg-surface-container-lowest border border-outline-variant/60 rounded-lg p-gutter-lg shadow-card ${className}`}>
      {children}
    </section>
  );
}

export const buttonPrimary =
  'inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-2.5 rounded-full bg-primary text-on-primary font-body text-label-lg hover:opacity-95 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary transition-opacity duration-[120ms]';

export const inputClass =
  'w-full rounded-md border border-outline-variant bg-surface-container-lowest px-3.5 py-2.5 text-body-md text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-1 focus:ring-primary outline-none';

const statusStyle: Record<ContributionStatus, string> = {
  PAID: 'bg-secondary-container text-on-secondary-container',
  PARTIAL: 'bg-primary-container text-on-primary-container',
  PENDING: 'bg-warning-container text-on-warning-container',
  EXEMPT: 'bg-surface-container text-on-surface-variant',
  VOID: 'bg-error-container text-on-error-container',
};

export function StatusChip({ status }: { status: ContributionStatus }) {
  return (
    <span className={`inline-block px-2.5 py-0.5 rounded-full text-label-sm whitespace-nowrap ${statusStyle[status]}`}>
      {ContributionStatusLabel[status]}
    </span>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error'; children: React.ReactNode }) {
  const style = tone === 'error' ? 'bg-error-container text-on-error-container' : 'bg-primary-container/40 text-on-surface border border-primary/30';
  return <div className={`rounded-md p-3 text-body-md ${style}`}>{children}</div>;
}
