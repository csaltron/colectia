import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { marked } from 'marked';

const DIR = path.join(process.cwd(), 'content', 'legal');

/** Textos legales en Markdown (content/legal). Son nuestros, no de usuarios: se pueden renderizar como HTML. */
export async function legalHtml(name: 'privacidad' | 'terminos'): Promise<string> {
  'use cache';
  return marked.parse(await readFile(path.join(DIR, `${name}.md`), 'utf8'), { async: false });
}
