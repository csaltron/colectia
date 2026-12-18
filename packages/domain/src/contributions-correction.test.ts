import { describe, expect, it } from 'vitest';
import {
  assertContributionCorrectable,
  exemptContributionSchema,
  previewContributionPlan,
  updateContributionSchema,
} from './index.js';

describe('corrección de cuotas', () => {
  it('permite corregir una cuota sin pagos ni pagos informados', () => {
    expect(() => assertContributionCorrectable({ voided: false, confirmedPayments: 0, pendingReports: 0 })).not.toThrow();
  });

  it('bloquea cuotas anuladas, con pagos o con pagos en revisión', () => {
    expect(() => assertContributionCorrectable({ voided: true, confirmedPayments: 0, pendingReports: 0 })).toThrow(/ya está anulada/);
    expect(() => assertContributionCorrectable({ voided: false, confirmedPayments: 1, pendingReports: 0 })).toThrow(/Anula primero el pago/);
    expect(() => assertContributionCorrectable({ voided: false, confirmedPayments: 0, pendingReports: 1 })).toThrow(/en revisión/);
  });

  it('exige motivo y algún cambio al editar', () => {
    expect(updateContributionSchema.safeParse({ reason: 'Monto mal ingresado' }).success).toBe(false);
    expect(updateContributionSchema.safeParse({ expectedAmount: 50_000, reason: 'x' }).success).toBe(false);
    expect(updateContributionSchema.safeParse({ expectedAmount: 50_000, reason: 'Monto mal ingresado' }).success).toBe(true);
  });

  it('exige motivo solo al eximir', () => {
    expect(exemptContributionSchema.safeParse({ exempt: true }).success).toBe(false);
    expect(exemptContributionSchema.safeParse({ exempt: true, reason: 'Beca del centro de padres' }).success).toBe(true);
    expect(exemptContributionSchema.safeParse({ exempt: false }).success).toBe(true);
  });

  it('resume el cobro antes de crearlo (caso real: 4 cuotas de 150.000)', () => {
    expect(previewContributionPlan({ amount: 150_000, dueDates: 4, families: 30 })).toEqual({
      perFamily: 600_000,
      contributions: 120,
      total: 18_000_000,
    });
  });
});

import { assertCloseConfirmation, closeConfirmationPhrase, matchesCloseConfirmation } from './index.js';

describe('confirmación escrita para cerrar el período', () => {
  it('pide la frase con el año del período', () => {
    expect(closeConfirmationPhrase(2026)).toBe('Cerrar período 2026');
  });

  it('tolera mayúsculas, espacios y la tilde, pero no otro año ni otro texto', () => {
    expect(matchesCloseConfirmation('Cerrar período 2026', 2026)).toBe(true);
    expect(matchesCloseConfirmation('  cerrar   PERIODO 2026 ', 2026)).toBe(true);
    expect(matchesCloseConfirmation('Cerrar período 2027', 2026)).toBe(false);
    expect(matchesCloseConfirmation('Cerrar 2026', 2026)).toBe(false);
    expect(matchesCloseConfirmation('', 2026)).toBe(false);
    expect(() => assertCloseConfirmation('si', 2026)).toThrow(/Cerrar período 2026/);
  });
});
