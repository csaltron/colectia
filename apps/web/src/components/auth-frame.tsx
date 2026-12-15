import { LogoMark } from './ui';

/** Marco centrado para inicio, ingreso y verificación. */
export function AuthFrame({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center p-gutter-lg">
      <div className="w-full max-w-md flex flex-col gap-gutter-lg">
        <header className="flex flex-col items-center text-center gap-2">
          <LogoMark />
          <h1 className="font-headline text-headline-lg text-on-surface">Colectia</h1>
          <p className="text-body-md text-on-surface-variant">Organiza, administra y comparte con transparencia.</p>
        </header>
        <section className="bg-surface-container-lowest border border-outline-variant/60 rounded-lg p-gutter-lg shadow-card flex flex-col gap-gutter-md">
          {children}
        </section>
        <footer className="text-center text-label-sm text-on-surface-variant">Comunidades educativas en Chile · Protección de datos</footer>
      </div>
    </main>
  );
}
