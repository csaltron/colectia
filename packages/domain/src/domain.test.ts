import { describe, expect, it } from 'vitest';
import {
  assertAllocationsMatch,
  buildReport,
  summarizeActivityBudget,
  assertDateInPeriod,
  overdraftWarning,
  assertCan,
  assertCanVoid,
  assertClp,
  assertPaymentAllowed,
  can,
  computeBalance,
  createMovementSchema,
  deriveContributionStatus,
  DomainError,
  formatClp,
  Permission,
  Role,
  summarizeCollection,
} from './index.js';

const C = 'CONFIRMED' as const;
const V = 'VOIDED' as const;

describe('montos', () => {
  it('acepta enteros y rechaza decimales o negativos', () => {
    expect(assertClp(5000)).toBe(5000);
    expect(() => assertClp(10.5)).toThrow();
    expect(() => assertClp(-1)).toThrow();
    expect(() => assertClp(0)).toThrow();
    expect(assertClp(0, { allowZero: true })).toBe(0);
  });
  it('formatea en pesos chilenos', () => {
    expect(formatClp(1234567).replace(/\s/g, ' ')).toMatch(/1\.234\.567/);
  });
});

describe('saldo', () => {
  it('usa fondo inicial + ingresos - egresos confirmados, ignorando anulados', () => {
    const r = computeBalance(100_000, [
      { type: 'INCOME', amount: 50_000, status: C },
      { type: 'INCOME', amount: 20_000, status: V },
      { type: 'EXPENSE', amount: 30_000, status: C },
    ]);
    expect(r).toEqual({ openingBalance: 100_000, totalIncome: 50_000, totalExpense: 30_000, balance: 120_000 });
  });
});

describe('anulación', () => {
  it('exige motivo, movimiento confirmado y período abierto', () => {
    expect(() => assertCanVoid({ status: C, periodClosed: false }, 'Monto mal digitado')).not.toThrow();
    expect(() => assertCanVoid({ status: C, periodClosed: false }, ' ')).toThrow(DomainError);
    expect(() => assertCanVoid({ status: V, periodClosed: false }, 'Duplicado')).toThrow(/ya está anulado/);
    expect(() => assertCanVoid({ status: C, periodClosed: true }, 'Duplicado')).toThrow(/cerrado/);
  });
});

describe('aportes', () => {
  const base = { expectedAmount: 10_000, exempt: false, voided: false };

  it('deriva estado desde pagos confirmados', () => {
    expect(deriveContributionStatus(base, [])).toBe('PENDING');
    expect(deriveContributionStatus(base, [{ amount: 4_000, status: C }])).toBe('PARTIAL');
    expect(deriveContributionStatus(base, [{ amount: 4_000, status: C }, { amount: 6_000, status: C }])).toBe('PAID');
    expect(deriveContributionStatus(base, [{ amount: 10_000, status: V }])).toBe('PENDING');
    expect(deriveContributionStatus({ ...base, exempt: true }, [])).toBe('EXEMPT');
    expect(deriveContributionStatus({ ...base, voided: true }, [])).toBe('VOID');
  });

  it('rechaza sobrepagos y pagos a aportes exentos', () => {
    expect(() => assertPaymentAllowed(base, [{ amount: 4_000, status: C }], 6_000)).not.toThrow();
    expect(() => assertPaymentAllowed(base, [{ amount: 4_000, status: C }], 6_001)).toThrow(/supera lo pendiente/);
    expect(() => assertPaymentAllowed({ ...base, exempt: true }, [], 1_000)).toThrow(/exento/);
  });

  it('resume recaudación sin contar exentos ni anulados', () => {
    const r = summarizeCollection([
      { contribution: base, payments: [{ amount: 10_000, status: C }] },
      { contribution: base, payments: [{ amount: 2_500, status: C }] },
      { contribution: { ...base, exempt: true }, payments: [] },
    ]);
    expect(r).toEqual({ expected: 20_000, collected: 12_500, pending: 7_500, collectionRate: 62.5 });
  });
});

describe('permisos', () => {
  it('el apoderado no registra movimientos ni ve aportes ajenos', () => {
    expect(can([Role.GUARDIAN], Permission.MOVEMENTS_WRITE)).toBe(false);
    expect(can([Role.GUARDIAN], Permission.CONTRIBUTIONS_READ_ALL)).toBe(false);
    expect(can([Role.GUARDIAN], Permission.RECEIPTS_READ)).toBe(true);
  });
  it('combina roles', () => {
    expect(can([Role.GUARDIAN, Role.TREASURER], Permission.MOVEMENTS_WRITE)).toBe(true);
    expect(() => assertCan([Role.BOARD], Permission.MOVEMENTS_WRITE)).toThrow(DomainError);
  });
});

describe('validación de movimientos', () => {
  const ok = { periodId: 'p1', type: 'INCOME', amount: 5000, occurredOn: '2027-03-10', description: 'Cuota marzo', contributionId: 'c1' };
  it('acepta un pago asociado a aporte', () => {
    expect(createMovementSchema.safeParse(ok).success).toBe(true);
  });
  it('rechaza decimales, sin categoría ni aporte, y egresos con aporte', () => {
    expect(createMovementSchema.safeParse({ ...ok, amount: 50.5 }).success).toBe(false);
    expect(createMovementSchema.safeParse({ ...ok, contributionId: undefined }).success).toBe(false);
    expect(createMovementSchema.safeParse({ ...ok, type: 'EXPENSE' }).success).toBe(false);
  });
});

describe('fecha y sobregiro', () => {
  it('rechaza fechas fuera del año del período', () => {
    expect(() => assertDateInPeriod('2027-03-10', 2027)).not.toThrow();
    expect(() => assertDateInPeriod('2026-12-15', 2027)).toThrow(/período 2027/);
  });
  it('advierte sin bloquear cuando el egreso deja saldo negativo', () => {
    expect(overdraftWarning(10_000, 5_000)).toBeNull();
    expect(overdraftWarning(10_000, 12_000)).toMatch(/negativo/);
  });
});

describe('presupuesto de actividad', () => {
  it('compara presupuesto con egresos confirmados', () => {
    const r = summarizeActivityBudget(100_000, [
      { type: 'EXPENSE', amount: 60_000, status: C },
      { type: 'EXPENSE', amount: 50_000, status: V },
      { type: 'INCOME', amount: 20_000, status: C },
    ]);
    expect(r).toEqual({ budget: 100_000, spent: 60_000, income: 20_000, remaining: 40_000, executionRate: 60 });
    expect(summarizeActivityBudget(0, []).executionRate).toBe(0);
  });
});

describe('rendición', () => {
  const mv = (id: string, type: 'INCOME' | 'EXPENSE', amount: number, occurredOn: string, category: string, status: 'CONFIRMED' | 'VOIDED' = 'CONFIRMED', receipts = 0) =>
    ({ id, type, amount, occurredOn, category, status, receipts, description: id });
  it('calcula saldo inicial con lo anterior al rango y agrupa por categoría', () => {
    const r = buildReport(100_000, [
      mv('a', 'INCOME', 50_000, '2027-03-05', 'Cuotas'),
      mv('b', 'EXPENSE', 20_000, '2027-03-20', 'Materiales', 'CONFIRMED', 1),
      mv('c', 'INCOME', 30_000, '2027-04-05', 'Cuotas'),
      mv('d', 'EXPENSE', 10_000, '2027-04-10', 'Transporte'),
      mv('e', 'EXPENSE', 99_000, '2027-04-11', 'Transporte', 'VOIDED'),
    ], '2027-04-01', '2027-04-30');
    expect(r.initialBalance).toBe(130_000);
    expect([r.totalIncome, r.totalExpense, r.finalBalance]).toEqual([30_000, 10_000, 150_000]);
    expect(r.rows.map((x) => x.id)).toEqual(['c', 'd']);
    expect(r.voided.map((x) => x.id)).toEqual(['e']);
    expect(r.byCategory).toEqual([
      { type: 'INCOME', category: 'Cuotas', total: 30_000 },
      { type: 'EXPENSE', category: 'Transporte', total: 10_000 },
    ]);
    expect(r.withoutReceipt).toBe(1);
  });
});

describe('cierre y excedentes', () => {
  it('exige que los destinos sumen el excedente', () => {
    expect(() => assertAllocationsMatch(100_000, [{ destination: 'CARRY_OVER', amount: 60_000 }, { destination: 'REFUND_FAMILIES', amount: 40_000 }])).not.toThrow();
    expect(() => assertAllocationsMatch(100_000, [{ destination: 'CARRY_OVER', amount: 90_000 }])).toThrow(/Deben coincidir/);
    expect(() => assertAllocationsMatch(100_000, [])).toThrow();
    expect(() => assertAllocationsMatch(100_000, [{ destination: 'CARRY_OVER', amount: 50_000 }, { destination: 'CARRY_OVER', amount: 50_000 }])).toThrow(/una sola vez/);
  });
  it('sin excedente no se asignan destinos', () => {
    expect(() => assertAllocationsMatch(0, [])).not.toThrow();
    expect(() => assertAllocationsMatch(-5_000, [{ destination: 'COMMON_FUND', amount: 1 }])).toThrow(/No hay excedente/);
  });
});
