import Link from 'next/link';
import { legalHtml } from '@/lib/legal';

/** Página de un texto legal. BORRADOR: quitar el aviso solo cuando lo apruebe un abogado y no queden [PENDIENTE]. */
export async function LegalPage({ name, title, version }: { name: 'privacidad' | 'terminos'; title: string; version: string }) {
  const html = await legalHtml(name);
  return (
    <main className="mx-auto max-w-2xl p-gutter-lg flex flex-col gap-gutter-md text-body-lg text-on-surface">
      <p className="rounded-md bg-warning-container text-on-warning-container p-3 text-body-md">
        Borrador ({version}). Pendiente de revisión legal antes del uso con familias reales.
      </p>
      <h1 className="font-headline text-headline-lg">{title}</h1>
      <article className="help-prose" dangerouslySetInnerHTML={{ __html: html }} />
      <Link href="/" className="text-primary underline self-start">Volver</Link>
    </main>
  );
}
