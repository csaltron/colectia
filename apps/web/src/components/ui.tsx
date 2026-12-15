import type { ContributionStatus } from '@colectia/domain';
import { ContributionStatusLabel } from '@colectia/domain';

/** Logo minimalista de Colectia: "C" índigo con punto esmeralda (Stitch). */
export function LogoMark({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const px = size === 'sm' ? 36 : 48;
  return (
    <svg width={px} height={px} viewBox="0 0 1024 1024" role="img" aria-label="Colectia" className="shrink-0 rounded-[20%] shadow-sm ring-1 ring-outline-variant/60">
      <rect width="1024" height="1024" rx="200" className="fill-surface-container-low" />
      <path d="M685.6 324.7A252 252 0 1 0 685.6 699.3" fill="none" stroke="currentColor" strokeWidth="90" strokeLinecap="round" className="text-primary" />
      <circle cx="706" cy="512" r="97" className="fill-secondary" />
    </svg>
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
