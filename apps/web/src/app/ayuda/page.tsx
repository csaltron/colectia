import type { Metadata } from 'next';
import Link from 'next/link';
import { LogoMark } from '@/components/ui';
import { helpPages } from '@/lib/help';

export const metadata: Metadata = { title: 'Ayuda · Colectia' };

export default async function HelpIndex() {
  const pages = await helpPages();
  return (
    <main className="mx-auto max-w-3xl p-gutter-lg flex flex-col gap-gutter-lg">
      <header className="flex items-center gap-3">
        <LogoMark />
        <div>
          <h1 className="font-headline font-semibold text-headline-lg text-on-surface">Ayuda</h1>
          <p className="text-body-md text-on-surface-variant">Guías cortas para usar Colectia en tu curso.</p>
        </div>
      </header>
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
        {pages.map((p) => (
          <li key={p.slug}>
            <Link
              href={`/ayuda/${p.slug}`}
              className="h-full flex flex-col gap-1 rounded-lg border border-outline-variant/60 bg-surface-container-lowest p-gutter-md shadow-card hover:border-primary/50 transition-colors duration-[120ms]"
            >
              <span className="font-headline font-semibold text-title-md text-on-surface">{p.title}</span>
              <span className="text-body-md text-on-surface-variant">{p.summary}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Link href="/cursos" className="text-body-md text-primary underline underline-offset-2 self-start">Ir a mis cursos</Link>
    </main>
  );
}
