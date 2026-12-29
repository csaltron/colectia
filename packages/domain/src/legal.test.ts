import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LEGAL_DOCUMENTS, legalAcceptanceSchema, pendingLegalDocuments, PRIVACY_POLICY_VERSION, TERMS_VERSION } from './legal.js';

/** Huella de cada texto publicado. Al cambiar un texto: versión nueva en legal.ts y huella nueva aquí. */
const PUBLISHED = {
  privacy: { file: 'privacidad', version: '2026-12-28-borrador-4', sha256: '27b8640ae7fd0bdfdda8240b6c48d8aa6e0a5a095588c490851602a2d1793063' },
  terms: { file: 'terminos', version: '2026-12-28-borrador-5', sha256: 'a35e90325f9e04062517500f7bf836fa805b01a58a4c25527ed21634dee80a8f' },
} as const;

describe('textos legales', () => {
  it.each(['privacy', 'terms'] as const)('%s: si cambia el texto, cambia la versión', (d) => {
    const text = readFileSync(new URL(`../../../apps/web/content/legal/${PUBLISHED[d].file}.md`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
    expect(
      { version: LEGAL_DOCUMENTS[d].version, sha256: createHash('sha256').update(text).digest('hex') },
      'El texto legal cambió: sube la versión en legal.ts y actualiza la versión y la huella en este archivo.',
    ).toEqual({ version: PUBLISHED[d].version, sha256: PUBLISHED[d].sha256 });
  });

  it('pide solo lo que falta', () => {
    expect(pendingLegalDocuments({ privacy: [], terms: [] })).toEqual(['privacy', 'terms']);
    expect(pendingLegalDocuments({ privacy: [PRIVACY_POLICY_VERSION], terms: [] })).toEqual(['terms']);
    expect(pendingLegalDocuments({ privacy: [PRIVACY_POLICY_VERSION], terms: ['vieja', TERMS_VERSION] })).toEqual([]);
  });

  it('una versión nueva se vuelve a pedir, salvo que la anterior siga siendo válida', () => {
    const accepted = { privacy: ['v1'], terms: ['v1'] };
    const documents = { privacy: { version: 'v2', stillValid: [] }, terms: { version: 'v2', stillValid: ['v1'] } };
    expect(pendingLegalDocuments(accepted, documents)).toEqual(['privacy']);
  });

  it('solo se acepta la versión vigente', () => {
    expect(legalAcceptanceSchema.safeParse({ terms: TERMS_VERSION }).success).toBe(true);
    expect(legalAcceptanceSchema.safeParse({ terms: 'vieja' }).success).toBe(false);
    expect(legalAcceptanceSchema.safeParse({}).success).toBe(false);
  });
});
