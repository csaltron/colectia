import Link from 'next/link';
import { AuthFooter, AuthHeader, LegalNote, MagicLinkForm } from '@/components/auth-shell';

export default function LoginPage() {
  return (
    <div className="min-h-screen flex flex-col bg-surface">
      <AuthHeader />
      <main className="flex-1 flex items-center justify-center px-gutter-md py-gutter-lg">
        <section className="w-full max-w-md bg-surface-container-lowest rounded-lg border border-outline-variant shadow-sm p-gutter-lg sm:p-gutter-xl flex flex-col gap-gutter-md">
          <div className="flex flex-col gap-gutter-xs">
            <h1 className="font-headline text-headline-lg text-on-surface">Iniciar sesión</h1>
            <p className="text-body-md text-on-surface-variant text-balance">
              ¿Estás empezando a usar Colectia?
              <Link href="/registro" className="text-label-lg text-primary hover:underline ml-1">Únete ahora</Link>
            </p>
          </div>
          <MagicLinkForm submitLabel="Enviar enlace de acceso" />
          <div className="flex items-center gap-gutter-sm" aria-hidden>
            <div className="flex-1 h-px bg-outline-variant" />
          </div>
          <p className="text-body-md text-on-surface-variant">
            ¿Te invitaron a un curso? Usa el correo en el que recibiste la invitación.
          </p>
          <LegalNote action="continuar" />
        </section>
      </main>
      <AuthFooter />
    </div>
  );
}
