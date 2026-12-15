/**
 * Montos en pesos chilenos (CLP). El peso no usa decimales, así que todo
 * monto es un entero. Nunca se usa float para dinero.
 */
export type Clp = number;

export class InvalidAmountError extends Error {
  constructor(value: unknown) {
    super(`Monto inválido: ${String(value)}. Debe ser un entero en pesos.`);
    this.name = 'InvalidAmountError';
  }
}

export function assertClp(value: number, { allowZero = false } = {}): Clp {
  if (!Number.isSafeInteger(value) || value < 0 || (!allowZero && value === 0)) {
    throw new InvalidAmountError(value);
  }
  return value;
}

export function sumClp(values: readonly Clp[]): Clp {
  return values.reduce((acc, v) => acc + v, 0);
}

const formatter = new Intl.NumberFormat('es-CL', {
  style: 'currency',
  currency: 'CLP',
  maximumFractionDigits: 0,
});

export function formatClp(value: Clp): string {
  return formatter.format(value);
}
