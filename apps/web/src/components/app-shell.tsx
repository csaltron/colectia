import Link from 'next/link';
import { LogoMark } from './ui';

export interface ShellContext {
  groupName?: string;
  schoolName?: string;
  year?: number;
  /** Enlaces del curso en la barra lateral; `active` marca la página actual. */
  links?: { href: string; label: string; active?: boolean }[];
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
        {context?.groupName && (
          <div className="rounded-md bg-surface-container-low border border-outline-variant/50 p-3 flex flex-col gap-1">
            <span className="text-label-sm text-primary">{context.groupName}</span>
            {context.schoolName && <span className="text-body-md text-on-surface">{context.schoolName}</span>}
            {context.year && <span className="text-label-sm text-on-surface-variant">Período académico {context.year}</span>}
          </div>
        )}
        <nav aria-label="Navegación principal" className="flex flex-col gap-1">
          {context?.links?.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={l.active ? 'page' : undefined}
              className={`px-3 py-2.5 rounded-full text-label-lg transition-colors duration-[120ms] ${l.active ? 'bg-primary-container text-on-primary-container' : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'}`}
            >
              {l.label}
            </Link>
          ))}
          <Link href="/cursos" className="px-3 py-2.5 rounded-full text-label-lg text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-colors duration-[120ms]">
            Mis cursos
          </Link>
        </nav>
      </aside>
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="min-h-16 py-2.5 px-gutter-lg bg-surface-container-lowest border-b border-outline-variant/60 flex flex-wrap items-center justify-between gap-gutter-sm sticky top-0 z-10">
          <div className="flex items-center gap-gutter-sm">
            <div className="lg:hidden"><LogoMark size="sm" /></div>
            <h1 className="font-headline font-semibold text-headline-md text-on-surface">{title}</h1>
          </div>
          {actions && <div className="flex flex-wrap items-center gap-gutter-sm">{actions}</div>}
        </header>
        <main className="p-gutter-lg max-w-[1280px] w-full mx-auto flex flex-col gap-gutter-lg">{children}</main>
      </div>
    </div>
  );
}
