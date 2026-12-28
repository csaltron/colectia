import { SetMetadata } from '@nestjs/common';
import { pendingLegalDocuments, type LegalAcceptance, type LegalDocument } from '@colectia/domain';
import type { Prisma } from '../generated/prisma/client.js';

export const ALLOW_WITHOUT_ACCEPTANCE = 'allowWithoutAcceptance';

/**
 * Ruta que una cuenta puede usar sin haber aceptado los textos legales vigentes. Solo para
 * aceptarlos o irse: ver la cuenta propia y eliminarla. Todo lo demás lo bloquea SessionGuard.
 */
export const AllowWithoutAcceptance = () => SetMetadata(ALLOW_WITHOUT_ACCEPTANCE, true);

/** Lo aceptado por una persona, para incluirlo en una consulta de User. */
export const acceptedVersionsSelect = {
  consents: { select: { policyVersion: true } },
  termsAcceptances: { select: { termsVersion: true } },
} as const;

type WithAcceptances = { consents: { policyVersion: string }[]; termsAcceptances: { termsVersion: string }[] };

/** Textos vigentes que faltan por aceptar; `renewal` si ya había aceptado una versión anterior. */
export function legalStatus(user: WithAcceptances): { document: LegalDocument; renewal: boolean }[] {
  const accepted = { privacy: user.consents.map((c) => c.policyVersion), terms: user.termsAcceptances.map((t) => t.termsVersion) };
  return pendingLegalDocuments(accepted).map((document) => ({ document, renewal: accepted[document].length > 0 }));
}

/** Guarda la aceptación. Repetirla no cambia la fecha de la primera. */
export async function recordLegalAcceptance(tx: Prisma.TransactionClient, userId: string, accepted: LegalAcceptance): Promise<void> {
  const { privacy: policyVersion, terms: termsVersion } = accepted;
  if (policyVersion) {
    await tx.consent.upsert({ where: { userId_policyVersion: { userId, policyVersion } }, update: {}, create: { userId, policyVersion } });
  }
  if (termsVersion) {
    await tx.termsAcceptance.upsert({ where: { userId_termsVersion: { userId, termsVersion } }, update: {}, create: { userId, termsVersion } });
  }
}
