import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { helpPage, helpPages } from '@/lib/help';

export async function generateStaticParams() {
  return (await helpPages()).map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const page = await helpPage((await params).slug);
  return { title: page ? `${page.title} · Ayuda · Colectia` : 'Ayuda · Colectia' };
}

export default async function HelpArticle({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = await helpPage(slug);
  if (!page) notFound();
  return (
    <main className="mx-auto max-w-3xl p-gutter-lg flex flex-col gap-gutter-md">
      <Link href="/ayuda" className="text-label-lg text-primary self-start">← Ayuda</Link>
      <h1 className="font-headline font-semibold text-headline-lg text-on-surface">{page.title}</h1>
      <article className="help-prose" dangerouslySetInnerHTML={{ __html: page.html }} />
    </main>
  );
}
