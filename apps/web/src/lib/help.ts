import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { marked } from 'marked';

/** Páginas de ayuda: Markdown en content/ayuda, con título y resumen en el encabezado. El orden lo da el prefijo numérico. */
const DIR = path.join(process.cwd(), 'content', 'ayuda');

export interface HelpPage {
  slug: string;
  title: string;
  summary: string;
  html: string;
}

function parse(file: string, raw: string): HelpPage {
  const m = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  const meta = Object.fromEntries((m?.[1] ?? '').split('\n').map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]));
  return {
    slug: file.replace(/^\d+-/, '').replace(/\.md$/, ''),
    title: meta.title ?? file,
    summary: meta.summary ?? '',
    // El contenido es nuestro (vive en el repo), no de usuarios: se puede renderizar como HTML.
    html: marked.parse(m?.[2] ?? raw, { async: false }),
  };
}

export async function helpPages(): Promise<HelpPage[]> {
  'use cache';
  const files = (await readdir(DIR)).filter((f) => f.endsWith('.md')).sort();
  return Promise.all(files.map(async (f) => parse(f, await readFile(path.join(DIR, f), 'utf8'))));
}

export async function helpPage(slug: string): Promise<HelpPage | undefined> {
  return (await helpPages()).find((p) => p.slug === slug);
}
