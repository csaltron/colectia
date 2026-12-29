import Link from 'next/link';
import { LogoMark } from './ui';
import { UserMenu } from './user-menu';
import { CourseSwitcher } from './course-switcher';

export interface ShellContext {
  groupId?: string;
  periodId?: string;
  groupName?: string;
  schoolName?: string;
  year?: number;
  /** Enlaces del curso en la barra lateral; `active` marca la página actual. */
  /** Enlaces del curso. `tool` marca herramientas de control (bitácora): van al final y separadas. */
  links?: { href: string; label: string; active?: boolean; tool?: boolean }[];
}

const ICONS: Record<string, React.ReactNode> = {
  'Resumen financiero': <path d="M4 19V10m6 9V5m6 14v-7m4 7H2" />,
  Actividades: <path d="M7 3v3m10-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z" />,
  'Miembros y familias': <path d="M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1m20 0v-1a4 4 0 0 0-3-3.9M15 3.1a4 4 0 0 1 0 7.8M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z" />,
  Rendición: <path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8l-5-5Zm0 0v5h5M9 13h6m-6 4h6" />,
  Bitácora: <path d="M12 8v4l3 2M3 12a9 9 0 1 0 3-6.7M3 4v4h4" />,
  'Mis cursos': <path d="M3 10.5 12 4l9 6.5M5 9v10h14V9" />,
  Cursos: <path d="M3 10.5 12 4l9 6.5M5 9v10h14V9" />,
  Solicitudes: <path d="M4 13h4l2 3h4l2-3h4M4 13v6h16v-6M4 13l3-8h10l3 8" />,
  'Cuentas habilitadas': <path d="M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm8-3 2 2 4-4" />,
};

const SHORT: Record<string, string> = { 'Cuentas habilitadas': 'Cuentas', 'Miembros y familias': 'Miembros', 'Resumen financiero': 'Resumen', 'Mis cursos': 'Cursos' };

/** Barra inferior en móvil (diseño Stitch del apoderado). Se oculta en escritorio. */
function MobileNav({ links: all }: { links: { href: string; label: string; active?: boolean }[] }) {
  // Caben 5 accesos. Si sobran, la bitácora sale de la barra (se llega desde Rendición), salvo que sea la página actual.
  const links = all.length > 5 ? all.filter((l) => l.label !== 'Bitácora' || l.active) : all;
  return (
    <nav
      aria-label="Navegación principal móvil"
      className="lg:hidden fixed bottom-0 inset-x-0 z-20 bg-surface-container-lowest border-t border-outline-variant/60 pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="flex justify-around">
        {links.map((l) => (
          <li key={l.href} className="flex-1">
            <Link
              href={l.href}
              aria-current={l.active ? 'page' : undefined}
              className={`flex flex-col items-center gap-1 py-2.5 text-label-sm ${l.active ? 'text-primary' : 'text-on-surface-variant'}`}
            >
              <span className={`flex items-center justify-center h-8 w-14 rounded-full ${l.active ? 'bg-primary-container text-on-primary-container' : ''}`}>
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  {ICONS[l.label] ?? <circle cx="12" cy="12" r="8" />}
                </svg>
              </span>
              <span className="text-center leading-tight">{SHORT[l.label] ?? l.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Barra lateral de escritorio + encabezado, según el diseño de Tesorería. */
export function AppShell({
  title,
  context,
  actions,
  children,
}: {
  title: string;
  context?: ShellContext;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen flex">
      <aside className="hidden lg:flex w-60 shrink-0 bg-surface-container-lowest border-r border-outline-variant/60 flex-col gap-gutter-lg p-gutter-md">
        <Link href="/cursos" className="flex items-center gap-gutter-sm px-2 pt-1">
          <LogoMark size="sm" />
          <div>
            <p className="font-headline font-semibold text-title-md text-on-surface leading-tight">Colectia</p>
            <p className="text-label-sm text-on-surface-variant">Transparencia escolar</p>
          </div>
        </Link>
        {context?.groupId && (
          <CourseSwitcher
            groupId={context.groupId}
            periodId={context.periodId}
            groupName={context.groupName}
            schoolName={context.schoolName}
            year={context.year}
          />
        )}
        <nav aria-label="Navegación principal" className="flex flex-col gap-1">
          {context?.links?.filter((l) => !l.tool).map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={l.active ? 'page' : undefined}
              className={`px-3 py-2.5 rounded-full text-label-lg transition-colors duration-[120ms] ${l.active ? 'bg-primary-container text-on-primary-container' : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'}`}
            >
              {l.label}
            </Link>
          ))}
          {context?.links?.some((l) => l.tool) && (
            <div className="mt-gutter-sm pt-gutter-sm border-t border-outline-variant/60 flex flex-col gap-1">
              <span className="px-3 pb-1 text-label-sm font-normal text-on-surface-variant uppercase tracking-wide">Control</span>
              {context.links.filter((l) => l.tool).map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  aria-current={l.active ? 'page' : undefined}
                  className={`flex items-center gap-2 px-3 py-2 rounded-full text-body-md transition-colors duration-[120ms] ${l.active ? 'bg-surface-container-high text-on-surface' : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'}`}
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    {ICONS[l.label]}
                  </svg>
                  {l.label}
                </Link>
              ))}
            </div>
          )}
          {!context?.groupId && (
            <Link
              href="/cursos"
              aria-current={context?.links ? undefined : 'page'}
              className={`px-3 py-2.5 rounded-full text-label-lg ${context?.links ? 'mt-gutter-sm text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface' : 'bg-primary-container text-on-primary-container'}`}
            >
              Mis cursos
            </Link>
          )}
        </nav>
      </aside>
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="min-h-16 py-2.5 px-gutter-lg bg-surface-container-lowest border-b border-outline-variant/60 flex flex-wrap items-center gap-gutter-sm sticky top-0 z-10">
          <div className="flex-1 min-w-0 flex items-center gap-gutter-sm">
            <div className="lg:hidden"><LogoMark size="sm" /></div>
            <h1 className="font-headline font-semibold text-headline-md text-on-surface">{title}</h1>
          </div>
          {/* En móvil la acción baja a su propia fila, para que la cuenta quede siempre arriba a la derecha. */}
          <div className="order-last basis-full sm:order-none sm:basis-auto empty:hidden">{actions}</div>
          <UserMenu />
        </header>
        <main className="p-gutter-lg pb-28 lg:pb-gutter-lg max-w-[1280px] w-full mx-auto flex flex-col gap-gutter-lg">{children}</main>
      </div>
      <MobileNav links={[...(context?.links ?? []), { href: '/cursos', label: 'Mis cursos' }]} />
    </div>
  );
}
