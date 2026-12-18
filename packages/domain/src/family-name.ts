import { z } from 'zod';

/** Partículas de apellidos que van en minúscula salvo al inicio: "De la Fuente", "Pérez de Arce". */
const PARTICLES = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'van', 'von', 'da', 'di']);
const WORD = /^[\p{L}]+(?:['’-][\p{L}]+)*$/u;
const PREFIX = /^familia(\s+|$)/i;

const capitalize = (w: string) => w.charAt(0).toLocaleUpperCase('es-CL') + w.slice(1).toLocaleLowerCase('es-CL');

export type FamilyNameResult = { ok: true; name: string } | { ok: false; message: string };

/**
 * Nombre homogéneo de familia (decisión de Carlos, 2026-12-17): "Familia Apellido Apellido",
 * con los apellidos del estudiante. Acepta que se escriba con o sin "Familia" delante, corrige
 * mayúsculas y espacios, y rechaza números, puntos u otros signos.
 */
export function normalizeFamilyName(input: string): FamilyNameResult {
  const surnames = input.trim().replace(/\s+/g, ' ').replace(PREFIX, '');
  const words = surnames.split(' ').filter(Boolean);
  const real = words.filter((w) => !PARTICLES.has(w.toLocaleLowerCase('es-CL')));
  if (!words.every((w) => WORD.test(w))) {
    return { ok: false, message: 'El nombre solo admite letras, espacios, guion y apóstrofo (sin números ni puntos).' };
  }
  if (real.length === 0) return { ok: false, message: 'Escribe los apellidos del estudiante, p. ej. «Pérez González».' };
  if (real.some((w) => w.length < 2)) return { ok: false, message: 'Cada apellido debe tener al menos dos letras.' };
  if (real.length > 3 || words.length > 6) return { ok: false, message: 'Usa como máximo dos o tres apellidos.' };
  const fixed = words.map((w, i) => {
    const lower = w.toLocaleLowerCase('es-CL');
    if (i > 0 && PARTICLES.has(lower)) return lower;
    // "o'higgins" → "O'Higgins", "pérez-cotapos" → "Pérez-Cotapos"
    return w.split(/(['’-])/).map((part) => (/^['’-]$/.test(part) ? part : capitalize(part))).join('');
  });
  const name = `Familia ${fixed.join(' ')}`;
  if (name.length > 80) return { ok: false, message: 'El nombre es demasiado largo.' };
  return { ok: true, name };
}

/** Esquema de nombre de familia: valida y devuelve el nombre ya normalizado. */
export const familyNameSchema = z.string().max(120).transform((value, ctx) => {
  const r = normalizeFamilyName(value);
  if (!r.ok) {
    ctx.addIssue({ code: 'custom', message: r.message });
    return z.NEVER;
  }
  return r.name;
});
