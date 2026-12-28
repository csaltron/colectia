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

/**
 * Jerarquía de una fila (tabla o lista): `rowTitle` para el dato que la identifica (familia, persona, movimiento),
 * `rowAmount` para su monto y `rowMeta` para lo que acompaña. En móvil el título es más grande que el resto.
 */
export const rowTitle = 'text-title-md md:text-label-lg';
export const rowAmount = 'text-title-md md:text-label-lg tabular-nums whitespace-nowrap';
export const rowMeta = 'block text-label-sm font-normal text-on-surface-variant';

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error'; children: React.ReactNode }) {
  const style = tone === 'error' ? 'bg-error-container text-on-error-container' : 'bg-primary-container/40 text-on-surface border border-primary/30';
  return <div className={`rounded-md p-3 text-body-md ${style}`}>{children}</div>;
}

export const buttonSecondary =
  'inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-2 rounded-full bg-surface-container-lowest text-primary border border-outline-variant text-label-lg hover:bg-surface-container-low disabled:opacity-50 transition-colors duration-[120ms]';

export const buttonGhost =
  'inline-flex items-center px-2.5 py-1 rounded-full text-label-sm text-primary hover:bg-primary-container/50 transition-colors duration-[120ms]';

/** Panel modal simple. */
export function Dialog({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/30 p-gutter-md" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} bg-surface-container-lowest rounded-lg shadow-card border border-outline-variant/60 p-gutter-lg flex flex-col gap-gutter-md max-h-[90vh] overflow-y-auto`}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between">
          <h2 className="font-headline font-semibold text-headline-md text-on-surface">{title}</h2>
          <button onClick={onClose} aria-label="Cerrar" className="text-on-surface-variant hover:text-on-surface text-headline-md px-2">×</button>
        </header>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="flex flex-col gap-1.5 min-w-0">
      <span className="text-label-sm text-on-surface">{label}</span>
      {children}
      {hint && <span className="text-label-sm font-normal text-on-surface-variant">{hint}</span>}
    </label>
  );
}

/** "8.500" o "$8500" → 8500. Devuelve NaN si no hay dígitos. */
export function parseClpInput(value: string): number {
  const digits = value.replace(/\D/g, '');
  return digits ? Number(digits) : NaN;
}
