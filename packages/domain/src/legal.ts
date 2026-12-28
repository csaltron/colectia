import { z } from 'zod';

/**
 * Textos legales y su aceptación. Son dos registros distintos: la autorización para tratar datos
 * (Ley 19.628) y la aceptación de los términos de uso.
 *
 * Al cambiar un texto de apps/web/content/legal:
 * 1. Cambia aquí su `version`. Una versión publicada nunca cambia de contenido: es la prueba de qué
 *    texto aceptó cada persona. legal.test.ts falla si el texto cambia y la versión no.
 * 2. Todas las cuentas deberán aceptarlo de nuevo al entrar. Solo si el cambio es menor (una falta de
 *    ortografía), agrega la versión anterior a `stillValid` y a esas personas no se les pedirá.
 */
export const LEGAL_DOCUMENTS = {
  privacy: { version: '2026-12-28-borrador-3', stillValid: [] },
  terms: { version: '2026-12-28-borrador-4', stillValid: [] },
} as const satisfies Record<string, { version: string; stillValid: readonly string[] }>;

export type LegalDocument = keyof typeof LEGAL_DOCUMENTS;
export const LEGAL_DOCUMENT_KEYS = Object.keys(LEGAL_DOCUMENTS) as LegalDocument[];

/** Versión vigente de la política de privacidad (apps/web/content/legal/privacidad.md). */
export const PRIVACY_POLICY_VERSION = LEGAL_DOCUMENTS.privacy.version;
/** Versión vigente de los términos de uso (apps/web/content/legal/terminos.md). */
export const TERMS_VERSION = LEGAL_DOCUMENTS.terms.version;

/** Versiones que cada persona ha aceptado, por documento. */
export type AcceptedVersions = Record<LegalDocument, readonly string[]>;

export function pendingLegalDocuments(
  accepted: AcceptedVersions,
  documents: Record<LegalDocument, { version: string; stillValid: readonly string[] }> = LEGAL_DOCUMENTS,
): LegalDocument[] {
  return LEGAL_DOCUMENT_KEYS.filter((d) => !accepted[d].some((v) => v === documents[d].version || documents[d].stillValid.includes(v)));
}

/** Código del 403 que recibe una cuenta con textos por aceptar. La web la lleva a /autorizacion. */
export const LEGAL_ACCEPTANCE_REQUIRED = 'LEGAL_ACCEPTANCE_REQUIRED';

const currentVersion = (d: LegalDocument) =>
  z.literal(LEGAL_DOCUMENTS[d].version, { message: 'Debes aceptar la versión vigente de los textos. Recarga la página y vuelve a intentarlo.' });

/** La web envía la versión que mostró, así nadie acepta un texto distinto del que vio. */
export const fullLegalAcceptanceSchema = z.object({ privacy: currentVersion('privacy'), terms: currentVersion('terms') });
/** Para cuentas con uno solo pendiente. */
export const legalAcceptanceSchema = fullLegalAcceptanceSchema
  .partial()
  .refine((a) => a.privacy !== undefined || a.terms !== undefined, { message: 'Indica qué texto aceptas.' });
export type LegalAcceptance = z.infer<typeof legalAcceptanceSchema>;
