import { z } from 'zod';
import { DomainError } from './errors.js';
import { sumClp, type Clp } from './money.js';

export const SurplusDestination = {
  REFUND_FAMILIES: 'REFUND_FAMILIES',
  CARRY_OVER: 'CARRY_OVER',
  COMMON_FUND: 'COMMON_FUND',
  CLOSING_ACTIVITY: 'CLOSING_ACTIVITY',
} as const;
export type SurplusDestination = (typeof SurplusDestination)[keyof typeof SurplusDestination];

export const SurplusDestinationLabel: Record<SurplusDestination, string> = {
  REFUND_FAMILIES: 'Devolución a las familias',
  CARRY_OVER: 'Traspaso al siguiente período',
  COMMON_FUND: 'Fondo común',
  CLOSING_ACTIVITY: 'Actividad de cierre',
};

export const closePeriodSchema = z.object({
  allocations: z
    .array(z.object({ destination: z.enum(SurplusDestination), amount: z.number().int().positive(), note: z.string().trim().max(200).optional() }))
    .max(4),
  notes: z.string().trim().max(500).optional(),
});
export type ClosePeriodInput = z.infer<typeof closePeriodSchema>;

/**
 * Regla 9: si hay excedente, su destino debe quedar registrado y sumar exactamente el saldo final.
 * Con saldo cero o negativo no se asignan destinos (el déficit queda en la rendición final).
 */
export function assertAllocationsMatch(finalBalance: Clp, allocations: readonly { destination: SurplusDestination; amount: Clp }[]): void {
  const total = sumClp(allocations.map((a) => a.amount));
  const destinations = new Set(allocations.map((a) => a.destination));
  if (destinations.size !== allocations.length) {
    throw new DomainError('ALLOCATION_MISMATCH', 'Cada destino puede aparecer una sola vez.');
  }
  if (finalBalance <= 0) {
    if (allocations.length) throw new DomainError('ALLOCATION_MISMATCH', 'No hay excedente que distribuir.');
    return;
  }
  if (total !== finalBalance) {
    throw new DomainError('ALLOCATION_MISMATCH', `Los destinos suman ${total} y el excedente es ${finalBalance}. Deben coincidir.`);
  }
}
