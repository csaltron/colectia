import { sumClp, type Clp } from './money.js';
import { MovementStatus, MovementType, type MovementStatus as MS, type MovementType as MT } from './movements.js';

export interface ReportMovement {
  id: string;
  type: MT;
  amount: Clp;
  status: MS;
  occurredOn: string; // YYYY-MM-DD
  description: string;
  category: string;
  receipts: number;
  voidReason?: string | null;
}

export interface Report {
  from: string;
  to: string;
  initialBalance: Clp;
  totalIncome: Clp;
  totalExpense: Clp;
  finalBalance: Clp;
  byCategory: { type: MT; category: string; total: Clp }[];
  /** Movimientos confirmados del rango, en orden cronológico. */
  rows: ReportMovement[];
  /** Anulados del rango: se informan aparte para mantener trazabilidad. */
  voided: ReportMovement[];
  withoutReceipt: number;
}

const signed = (m: ReportMovement) => (m.type === MovementType.INCOME ? m.amount : -m.amount);

/**
 * Rendición (PRD 5.8): saldo inicial = fondo inicial + movimientos confirmados anteriores al rango.
 * Fechas ISO comparables como texto.
 */
export function buildReport(openingBalance: Clp, movements: readonly ReportMovement[], from: string, to: string): Report {
  const confirmed = movements.filter((m) => m.status === MovementStatus.CONFIRMED);
  const before = confirmed.filter((m) => m.occurredOn < from);
  const inRange = (m: ReportMovement) => m.occurredOn >= from && m.occurredOn <= to;
  const rows = confirmed.filter(inRange).sort((a, b) => a.occurredOn.localeCompare(b.occurredOn));
  const initialBalance = openingBalance + sumClp(before.map(signed));
  const totalIncome = sumClp(rows.filter((m) => m.type === MovementType.INCOME).map((m) => m.amount));
  const totalExpense = sumClp(rows.filter((m) => m.type === MovementType.EXPENSE).map((m) => m.amount));

  const cats = new Map<string, { type: MT; category: string; total: Clp }>();
  for (const m of rows) {
    const key = `${m.type}|${m.category}`;
    const c = cats.get(key) ?? { type: m.type, category: m.category, total: 0 };
    c.total += m.amount;
    cats.set(key, c);
  }
  const byCategory = [...cats.values()].sort((a, b) => a.type.localeCompare(b.type) * -1 || b.total - a.total);

  return {
    from,
    to,
    initialBalance,
    totalIncome,
    totalExpense,
    finalBalance: initialBalance + totalIncome - totalExpense,
    byCategory,
    rows,
    voided: movements.filter((m) => m.status === MovementStatus.VOIDED && inRange(m)),
    withoutReceipt: rows.filter((m) => m.type === MovementType.EXPENSE && m.receipts === 0).length,
  };
}
