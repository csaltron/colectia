import { assertClp, sumClp, type Clp } from './money.js';
import { DomainError } from './errors.js';

export const MovementType = { INCOME: 'INCOME', EXPENSE: 'EXPENSE' } as const;
export type MovementType = (typeof MovementType)[keyof typeof MovementType];

export const MovementStatus = { CONFIRMED: 'CONFIRMED', VOIDED: 'VOIDED' } as const;
export type MovementStatus = (typeof MovementStatus)[keyof typeof MovementStatus];

export interface MovementLike {
  type: MovementType;
  amount: Clp;
  status: MovementStatus;
}

export interface BalanceSummary {
  openingBalance: Clp;
  totalIncome: Clp;
  totalExpense: Clp;
  balance: Clp;
}

/**
 * Regla 4 y 5 del PRD: el saldo se calcula solo con movimientos efectivos
 * (confirmados). Los compromisos de pago (aportes) nunca entran aquí.
 */
export function computeBalance(openingBalance: Clp, movements: readonly MovementLike[]): BalanceSummary {
  assertClp(openingBalance, { allowZero: true });
  const confirmed = movements.filter((m) => m.status === MovementStatus.CONFIRMED);
  const totalIncome = sumClp(confirmed.filter((m) => m.type === MovementType.INCOME).map((m) => m.amount));
  const totalExpense = sumClp(confirmed.filter((m) => m.type === MovementType.EXPENSE).map((m) => m.amount));
  return {
    openingBalance,
    totalIncome,
    totalExpense,
    balance: openingBalance + totalIncome - totalExpense,
  };
}

export interface VoidableMovement {
  status: MovementStatus;
  periodClosed: boolean;
}

/**
 * Regla 2: los movimientos confirmados no se eliminan. Se anulan con un motivo,
 * y la anulación queda registrada (quién, cuándo, por qué).
 */
export function assertCanVoid(movement: VoidableMovement, reason: string): void {
  if (movement.periodClosed) {
    throw new DomainError('PERIOD_CLOSED', 'El período está cerrado; no se puede modificar.');
  }
  if (movement.status !== MovementStatus.CONFIRMED) {
    throw new DomainError('ALREADY_VOIDED', 'El movimiento ya está anulado.');
  }
  if (reason.trim().length < 5) {
    throw new DomainError('VOID_REASON_REQUIRED', 'Indica el motivo de la anulación (mínimo 5 caracteres).');
  }
}

/** Regla 8: un período cerrado no acepta escrituras. */
export function assertPeriodOpen(periodClosed: boolean): void {
  if (periodClosed) {
    throw new DomainError('PERIOD_CLOSED', 'El período está cerrado; no se puede modificar.');
  }
}

/** La fecha de un movimiento debe caer dentro del año académico del período (decisión de Carlos, 2026-12-15). */
export function assertDateInPeriod(occurredOn: string, periodYear: number): void {
  if (!occurredOn.startsWith(`${periodYear}-`)) {
    throw new DomainError('DATE_OUTSIDE_PERIOD', `La fecha debe estar dentro del período ${periodYear}.`);
  }
}

/** Advertencia, no bloqueo: un egreso puede dejar el saldo negativo (decisión de Carlos, 2026-12-15). */
export function overdraftWarning(balance: Clp, expense: Clp): string | null {
  const after = balance - expense;
  return after < 0 ? `Este egreso deja el saldo en negativo (${after}).` : null;
}

export interface ActivityBudgetSummary {
  budget: Clp;
  spent: Clp;
  income: Clp;
  /** Presupuesto menos gasto; negativo = sobre presupuesto. */
  remaining: Clp;
  /** Porcentaje del presupuesto ejecutado, 0 si no hay presupuesto. */
  executionRate: number;
}

/** Presupuesto versus ejecución de una actividad (PRD 5.4), solo con movimientos confirmados. */
export function summarizeActivityBudget(budget: Clp, movements: readonly MovementLike[]): ActivityBudgetSummary {
  const { totalIncome, totalExpense } = computeBalance(0, movements);
  return {
    budget,
    spent: totalExpense,
    income: totalIncome,
    remaining: budget - totalExpense,
    executionRate: budget === 0 ? 0 : Math.round((totalExpense / budget) * 1000) / 10,
  };
}
