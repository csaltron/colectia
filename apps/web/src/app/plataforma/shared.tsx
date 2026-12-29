import type { ShellContext } from '@/components/app-shell';

/** Navegación de «Administrar Colectia»: pantallas separadas, como el menú de un curso. */
export function platformContext(active: 'cursos' | 'solicitudes' | 'cuentas'): ShellContext {
  return {
    links: [
      { href: '/plataforma/cursos', label: 'Cursos', active: active === 'cursos' },
      { href: '/plataforma/solicitudes', label: 'Solicitudes', active: active === 'solicitudes' },
      { href: '/plataforma/cuentas', label: 'Cuentas habilitadas', active: active === 'cuentas' },
    ],
  };
}

export const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });
export const persona = (p: { email: string; name: string | null }) => p.name?.trim() || p.email;

export const th = 'px-gutter-md py-2.5 text-label-sm text-on-surface-variant text-left font-medium';
export const td = 'px-gutter-md py-3 text-body-md align-top';

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`px-3 py-1.5 rounded-full text-label-lg border transition-colors duration-[120ms] ${active ? 'bg-primary-container text-on-primary-container border-transparent' : 'border-outline-variant/60 text-on-surface-variant hover:bg-surface-container-low'}`}
    >
      {children}
    </button>
  );
}

export function Badge({ tone, children }: { tone: 'warn' | 'error' | 'neutral'; children: React.ReactNode }) {
  const cls = tone === 'error' ? 'bg-error-container text-on-error-container' : tone === 'warn' ? 'bg-warning-container text-on-warning-container' : 'bg-surface-container-high text-on-surface-variant';
  return <span className={`inline-block px-2 py-0.5 rounded-full text-label-sm ${cls}`}>{children}</span>;
}
