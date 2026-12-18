import { z } from 'zod';
import { normalizeFamilyName } from './family-name.js';

export const MAX_IMPORT_ROWS = 200;

export interface FamilyImportRow {
  /** Línea en la planilla (1 = primera fila), para mensajes de error. */
  line: number;
  displayName: string;
  email?: string;
}

export interface FamilyImportResult {
  rows: FamilyImportRow[];
  errors: { line: number; message: string }[];
}

const emailSchema = z.email();
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Clave para detectar familias repetidas sin importar mayúsculas, tildes ni espacios. */
export function familyKey(name: string): string {
  return norm(name).replace(/\s+/g, ' ');
}

function findColumns(header: string[]): { name: number; email: number } | null {
  const h = header.map(norm);
  // Encabezado = celda corta tipo "Familia" o "Nombre familia", no un dato como "Familia Pérez".
  const name = h.findIndex((c) => /^(familias?|nombre( de la)?( familia)?|familia \/ nombre)$/.test(c));
  if (name === -1) return null;
  const email = h.findIndex((c) => !c.includes('@') && /^(correo|e-?mail|mail)/.test(c));
  return { name, email };
}

/**
 * Lee las filas de una planilla. Si la primera fila tiene una columna "Familia",
 * se usa como encabezado (y opcionalmente "Correo"); si no, la columna A es el nombre
 * y la B el correo.
 */
export function parseFamilyImport(table: readonly (readonly unknown[])[]): FamilyImportResult {
  const cells = table.map((r) => r.map((c) => (c === null || c === undefined ? '' : String(c).trim())));
  let cols = { name: 0, email: 1 };
  let start = 0;
  const header = cells[0] ? findColumns(cells[0]) : null;
  if (header) {
    cols = header;
    start = 1;
  }

  const rows: FamilyImportRow[] = [];
  const errors: FamilyImportResult['errors'] = [];
  const seen = new Set<string>();
  for (let i = start; i < cells.length; i++) {
    const line = i + 1;
    const r = cells[i];
    const rawName = (r[cols.name] ?? '').replace(/\s+/g, ' ');
    const rawEmail = cols.email >= 0 ? (r[cols.email] ?? '') : '';
    if (!rawName && !rawEmail) continue; // fila vacía
    const normalized = normalizeFamilyName(rawName);
    if (!normalized.ok) {
      errors.push({ line, message: `"${rawName}": ${normalized.message}` });
      continue;
    }
    const displayName = normalized.name;
    const key = familyKey(displayName);
    if (seen.has(key)) {
      errors.push({ line, message: `"${displayName}" está repetida en la planilla.` });
      continue;
    }
    let email: string | undefined;
    if (rawEmail) {
      const parsed = emailSchema.safeParse(rawEmail.toLowerCase());
      if (!parsed.success) {
        errors.push({ line, message: `El correo "${rawEmail}" no es válido.` });
        continue;
      }
      email = parsed.data;
    }
    seen.add(key);
    rows.push({ line, displayName, email });
  }
  if (rows.length > MAX_IMPORT_ROWS) {
    errors.push({ line: 0, message: `Máximo ${MAX_IMPORT_ROWS} familias por importación.` });
    rows.length = MAX_IMPORT_ROWS;
  }
  return { rows, errors };
}

/** CSV simple: detecta ";" o "," como separador y respeta comillas dobles. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const out: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      out.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    out.push(row);
  }
  return out;
}
