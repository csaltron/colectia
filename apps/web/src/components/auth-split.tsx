import { LogoMark } from './ui';

const points = [
  ['Cuotas al día', 'Cada familia ve lo que debe y lo que pagó, sin planillas.'],
  ['Gastos con respaldo', 'Cada movimiento queda con su comprobante y no se borra.'],
  ['Rendición en un clic', 'PDF y Excel listos para la reunión de apoderados.'],
] as const;

/** Pantalla de ingreso en dos columnas: marca a la izquierda (escritorio) y formulario a la derecha. */
export function AuthSplit({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen grid lg:grid-cols-2">
      <section className="hidden lg:flex flex-col justify-between bg-primary text-on-primary p-12">
        <div className="flex items-center gap-gutter-sm">
          <span className="rounded-[20%] bg-surface-container-lowest p-0.5"><LogoMark size="sm" /></span>
          <span className="font-headline font-semibold text-title-md">Colectia</span>
        </div>
        <div className="flex flex-col gap-gutter-lg max-w-md">
          <h2 className="font-headline text-display-lg leading-tight">Organiza, administra y comparte con transparencia.</h2>
          <ul className="flex flex-col gap-gutter-md">
            {points.map(([title, text]) => (
              <li key={title} className="flex gap-gutter-sm">
                <span aria-hidden className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-secondary-container" />
                <span>
                  <span className="block text-label-lg">{title}</span>
                  <span className="block text-body-md opacity-80">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-label-sm opacity-70">Para cursos y comunidades educativas en Chile.</p>
      </section>
      <section className="flex flex-col items-center justify-center p-gutter-lg bg-surface">
        <div className="w-full max-w-sm flex flex-col gap-gutter-lg">
          <header className="flex flex-col gap-2">
            <div className="lg:hidden flex items-center gap-gutter-sm mb-2">
              <LogoMark size="sm" />
              <span className="font-headline font-semibold text-title-md text-on-surface">Colectia</span>
            </div>
            <h1 className="font-headline font-semibold text-headline-lg text-on-surface">Ingresa a tu curso</h1>
            <p className="text-body-md text-on-surface-variant">Sin contraseñas: te enviamos un enlace de acceso a tu correo.</p>
          </header>
          {children}
          <footer className="text-label-sm font-normal text-on-surface-variant">
            Al ingresar aceptas el tratamiento de tus datos según la{' '}
            <a href="/privacidad" className="text-primary underline">política de privacidad</a>.
          </footer>
        </div>
      </section>
    </main>
  );
}
