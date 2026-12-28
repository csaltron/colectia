import { z } from 'zod';
import { DomainError } from './errors.js';

/**
 * Eliminación de datos personales. Los movimientos, montos, fechas y cuotas se conservan;
 * lo que se borra o reemplaza son los datos que identifican a una persona o familia.
 */

/** Firma de quien eliminó su cuenta, en la bitácora y donde antes iba su nombre. */
export const DELETED_PERSON_LABEL = 'Persona eliminada';
/** Reemplaza correos en invitaciones, bitácora e historial de la plataforma. */
export const DELETED_EMAIL_LABEL = 'Correo eliminado';
/** Reemplaza textos libres que hablan de una familia o persona (motivos, notas). */
export const DELETED_TEXT_LABEL = 'Dato eliminado';
export const DELETED_FILE_LABEL = 'Comprobante eliminado';

/** Nunca choca con una familia real: los nombres de familia no admiten números. */
export function retiredFamilyName(n: number): string {
  return `Familia retirada ${n}`;
}

/**
 * Acciones con dinero. Quien las hizo en un período aún abierto espera al cierre para eliminar
 * su cuenta, así la rendición no queda firmada por «Persona eliminada».
 */
export const MONEY_AUDIT_ACTIONS = [
  'movement.create',
  'movement.void',
  'receipt.upload',
  'payment-report.approve',
  'payment-report.reject',
  'contribution.update',
  'contribution.void',
  'contribution.exempt',
  'contribution.unexempt',
  'plan.void',
] as const;

export type AccountDeletionBlockerCode = 'PLATFORM_ADMIN' | 'LAST_ADMIN' | 'PENDING_REPORT' | 'OPEN_PERIOD_MONEY';
export interface AccountDeletionBlocker {
  code: AccountDeletionBlockerCode;
  message: string;
}

export function accountDeletionBlocker(code: AccountDeletionBlockerCode, course = ''): AccountDeletionBlocker {
  const messages: Record<AccountDeletionBlockerCode, string> = {
    PLATFORM_ADMIN: 'Tu correo administra Colectia. Quítalo primero de la configuración de la plataforma.',
    LAST_ADMIN: `Eres el único administrador de ${course}. Asigna a otra persona como administradora antes de eliminar tu cuenta.`,
    PENDING_REPORT: `Tienes un pago informado por revisar en ${course}. Espera a que tesorería lo apruebe o lo rechace.`,
    OPEN_PERIOD_MONEY: `Registraste o validaste dinero en ${course}, y ese período sigue abierto. Podrás eliminar tu cuenta cuando se cierre.`,
  };
  return { code, message: messages[code] };
}

/** Solo este bloqueo lo puede levantar soporte, ante un pedido formal (docs/soporte.md). */
export function isOverridable(b: AccountDeletionBlocker): boolean {
  return b.code === 'OPEN_PERIOD_MONEY';
}

export const deletionConfirmationSchema = z.object({ confirmation: z.string().max(320) });

/** La persona escribe su correo, o el admin el nombre de la familia, para confirmar algo irreversible. */
export function assertDeletionConfirmation(typed: string, expected: string): void {
  const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('es-CL');
  if (norm(typed) !== norm(expected)) throw new DomainError('CONFIRMATION_MISMATCH', `Para confirmar, escribe «${expected}».`);
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Reemplaza nombres dentro de textos. `others` son nombres que deben quedar intactos aunque
 * contengan a uno de los buscados: borrar «Familia Soto» no toca «Familia Soto Rojas».
 */
export function nameReplacer(targets: string[], replacement: string, others: string[] = []): (text: string) => string {
  const norm = (s: string) => s.toLocaleLowerCase('es-CL');
  const wanted = new Set(targets.filter(Boolean).map(norm));
  if (wanted.size === 0) return (t) => t;
  const all = [...new Set([...targets, ...others].filter(Boolean))].sort((a, b) => b.length - a.length);
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${all.map(escapeRegExp).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  return (text) => text.replace(re, (m) => (wanted.has(norm(m)) ? replacement : m));
}

/** Recorre un JSON de la bitácora: transforma cada texto y reemplaza por completo las claves indicadas. */
export function scrubJson(value: unknown, text: (s: string) => string, clearKeys: Record<string, string> = {}): unknown {
  if (typeof value === 'string') return text(value);
  if (Array.isArray(value)) return value.map((v) => scrubJson(v, text, clearKeys));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, typeof v === 'string' && Object.hasOwn(clearKeys, k) ? clearKeys[k] : scrubJson(v, text, clearKeys)]),
    );
  }
  return value;
}
