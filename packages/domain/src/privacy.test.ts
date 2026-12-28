import { describe, expect, it } from 'vitest';
import { assertDeletionConfirmation, nameReplacer, retiredFamilyName, scrubJson } from './privacy.js';

describe('eliminación de datos personales', () => {
  it('reemplaza el nombre sin tocar familias que lo contienen', () => {
    const r = nameReplacer(['Familia Soto'], retiredFamilyName(1), ['Familia Soto Rojas', 'Familia Soto (Ana)']);
    expect(r('Pago Familia Soto marzo')).toBe('Pago Familia retirada 1 marzo');
    expect(r('familia soto, Familia Soto Rojas y Familia Soto (Ana)')).toBe('Familia retirada 1, Familia Soto Rojas y Familia Soto (Ana)');
    expect(r('Familia Sotomayor')).toBe('Familia Sotomayor');
  });

  it('un correo no se confunde con otro que lo contiene', () => {
    const r = nameReplacer(['ana@x.cl'], 'Correo eliminado', ['mariana@x.cl']);
    expect(r('ana@x.cl y mariana@x.cl')).toBe('Correo eliminado y mariana@x.cl');
  });

  it('limpia JSON anidado y claves completas, y respeta números y nulos', () => {
    const r = nameReplacer(['Familia Soto'], 'X');
    expect(scrubJson({ families: ['Familia Soto', 'Familia Vera'], reason: 'cesantía', amount: 5000, exempt: null }, r, { reason: 'Dato eliminado' })).toEqual({
      families: ['X', 'Familia Vera'],
      reason: 'Dato eliminado',
      amount: 5000,
      exempt: null,
    });
  });

  it('exige escribir la confirmación', () => {
    expect(() => assertDeletionConfirmation(' familia  soto ', 'Familia Soto')).not.toThrow();
    expect(() => assertDeletionConfirmation('Soto', 'Familia Soto')).toThrow('Familia Soto');
  });
});
