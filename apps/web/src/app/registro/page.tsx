import Link from 'next/link';
import { AuthFooter, AuthHeader, LegalNote, MagicLinkForm } from '@/components/auth-shell';
import Image from 'next/image';
import { buttonPrimary } from '@/components/ui';

/** Registro de usuarios nuevos (estilo LinkedIn). Crea la cuenta con enlace mágico; no usa contraseña. */
export default function RegistroPage() {
  return (
    <div className="min-h-screen flex flex-col bg-surface-container-lowest">
      <AuthHeader
        actions={
          <Link href="/login" className={buttonPrimary}>Iniciar sesión</Link>
        }
      />
      <main className="w-full max-w-7xl mx-auto px-gutter-lg py-gutter-xl lg:py-section flex-1 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-center">
          <section className="lg:col-span-6 flex flex-col gap-gutter-lg max-w-xl">
            <h1 className="font-headline text-[28px] leading-[34px] lg:text-display-lg text-on-surface text-balance">
              ¡Te damos la bienvenida a la tesorería de tu curso!
            </h1>
            <div className="max-w-md bg-surface-container-low p-gutter-lg rounded-lg border border-outline-variant flex flex-col gap-gutter-md">
              <h2 className="font-headline font-semibold text-title-md text-on-surface">Crea tu cuenta en Colectia</h2>
              <MagicLinkForm withName submitLabel="Aceptar y unirse" />
            </div>
            <div className="max-w-md">
              <LegalNote action="unirte o iniciar sesión" />
            </div>
            <p className="text-body-md text-on-surface">
              ¿Ya formas parte de un curso en Colectia?
              <Link href="/login" className="text-label-lg text-primary hover:underline ml-1">Inicia sesión</Link>
            </p>
          </section>
          <section className="lg:col-span-6 flex justify-center lg:justify-end">
            <div className="w-full max-w-xl rounded-xl overflow-hidden bg-surface-container-low border border-outline-variant">
              <Image
                src="/ilustracion-registro.jpg"
                width={512}
                height={382}
                priority
                alt="Dos apoderados revisan en un computador las finanzas y cuotas del curso"
                className="w-full h-auto object-cover"
              />
            </div>
          </section>
        </div>
      </main>
      <AuthFooter bordered />
    </div>
  );
}
