import { assertClp, sumClp, type Clp } from './money.js';
import { DomainError } from './errors.js';
import { MovementStatus, type MovementStatus as MovementStatusT } from './movements.js';

export const ContributionStatus = {
  PENDING: 'PENDING',
  PARTIAL: 'PARTIAL',
  PAID: 'PAID',
  EXEMPT: 'EXEMPT',
  VOID: 'VOID',
} as const;
export type ContributionStatus = (typeof ContributionStatus)[keyof typeof ContributionStatus];

export const ContributionStatusLabel: Record<ContributionStatus, string> = {
  PENDING: 'Pendiente',
  PARTIAL: 'Parcialmente pagado',
  PAID: 'Pagado',
  EXEMPT: 'Exento',
  VOID: 'Anulado',
};

export interface PaymentLike {
  amount: Clp;
  status: MovementStatusT;
}

export interface ContributionState {
  expectedAmount: Clp;
  exempt: boolean;
  voided: boolean;
}

export function paidAmount(payments: readonly PaymentLike[]): Clp {
  return sumClp(payments.filter((p) => p.status === MovementStatus.CONFIRMED).map((p) => p.amount));
}

/**
 * El estado se deriva de los pagos confirmados, salvo exento y anulado, que son
 * decisiones explícitas de la directiva. Así nunca se desincroniza.
 */
export function deriveContributionStatus(
  contribution: ContributionState,
  payments: readonly PaymentLike[],
): ContributionStatus {
  if (contribution.voided) return ContributionStatus.VOID;
  if (contribution.exempt) return ContributionStatus.EXEMPT;
  const paid = paidAmount(payments);
  if (paid === 0) return ContributionStatus.PENDING;
  if (paid < contribution.expectedAmount) return ContributionStatus.PARTIAL;
  return ContributionStatus.PAID;
}

export function pendingAmount(contribution: ContributionState, payments: readonly PaymentLike[]): Clp {
  if (contribution.voided || contribution.exempt) return 0;
  return Math.max(0, contribution.expectedAmount - paidAmount(payments));
}

/**
 * Un pago no puede superar lo pendiente. El excedente se registra como aporte
 * voluntario aparte, para no generar saldos a favor confusos.
 */
export function assertPaymentAllowed(
  contribution: ContributionState,
  payments: readonly PaymentLike[],
  amount: Clp,
): void {
  assertClp(amount);
  if (contribution.voided || contribution.exempt) {
    throw new DomainError('CONTRIBUTION_NOT_PAYABLE', 'El aporte está exento o anulado; no admite pagos.');
  }
  const pending = pendingAmount(contribution, payments);
  if (amount > pending) {
    throw new DomainError(
      'OVERPAYMENT',
      `El pago (${amount}) supera lo pendiente (${pending}). Registra la diferencia como aporte voluntario.`,
    );
  }
}

export interface CollectionSummary {
  expected: Clp;
  collected: Clp;
  pending: Clp;
  /** Porcentaje de recaudación, 0 a 100, redondeado a un decimal. */
  collectionRate: number;
}

/** Resumen para el dashboard: compromisos vs. dinero efectivamente recibido. */
export function summarizeCollection(
  items: readonly { contribution: ContributionState; payments: readonly PaymentLike[] }[],
): CollectionSummary {
  const billable = items.filter((i) => !i.contribution.voided && !i.contribution.exempt);
  const expected = sumClp(billable.map((i) => i.contribution.expectedAmount));
  const collected = sumClp(billable.map((i) => Math.min(paidAmount(i.payments), i.contribution.expectedAmount)));
  const pending = sumClp(billable.map((i) => pendingAmount(i.contribution, i.payments)));
  const collectionRate = expected === 0 ? 0 : Math.round((collected / expected) * 1000) / 10;
  return { expected, collected, pending, collectionRate };
}

/** Lo que impide corregir una cuota: pagos confirmados o pagos informados aún sin revisar. */
export interface ContributionUsage {
  voided: boolean;
  confirmedPayments: number;
  pendingReports: number;
}

/**
 * Anular, eximir o editar una cuota solo se permite si no tiene dinero asociado.
 * Los movimientos nunca se borran: si hay un pago, primero se anula el pago.
 */
export function assertContributionCorrectable(usage: ContributionUsage): void {
  if (usage.voided) {
    throw new DomainError('ALREADY_VOIDED', 'La cuota ya está anulada.');
  }
  if (usage.confirmedPayments > 0) {
    throw new DomainError(
      'CONTRIBUTION_HAS_PAYMENTS',
      'La cuota tiene pagos registrados. Anula primero el pago en Ingresos y egresos.',
    );
  }
  if (usage.pendingReports > 0) {
    throw new DomainError(
      'CONTRIBUTION_HAS_REPORTS',
      'La cuota tiene un pago informado en revisión. Apruébalo o recházalo primero.',
    );
  }
}

/** Resumen de lo que generará un cobro, para mostrarlo antes de confirmar. */
export function previewContributionPlan(input: { amount: Clp; dueDates: number; families: number }) {
  const perFamily = input.amount * input.dueDates;
  const contributions = input.dueDates * input.families;
  return { perFamily, contributions, total: perFamily * input.families };
}
