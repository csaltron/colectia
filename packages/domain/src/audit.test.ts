import { describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS, auditActionLabel, auditActionsIn, describeAuditChange } from './audit.js';

describe('bitácora', () => {
  it('traduce acciones conocidas y deja el código si es desconocida', () => {
    expect(auditActionLabel('movement.void')).toBe('Anuló un movimiento');
    expect(auditActionLabel('algo.nuevo')).toBe('algo.nuevo');
  });

  it('agrupa por categoría sin dejar acciones fuera', () => {
    const all = (['movements', 'contributions', 'activities', 'members', 'course', 'views'] as const).flatMap(auditActionsIn);
    expect(all.sort()).toEqual(Object.keys(AUDIT_ACTIONS).sort());
    expect(auditActionsIn('views')).toEqual(['receipt.view', 'payment-report.view']);
  });

  it('muestra antes → después y el motivo', () => {
    expect(describeAuditChange('activity.status', { status: 'DONE' }, { status: 'PLANNED' })).toEqual(['Estado: Realizada → Planificada']);
    expect(describeAuditChange('contribution.update', { expectedAmount: 10000, dueDate: '2027-03-10' }, { expectedAmount: 12000, dueDate: '2027-03-10', reason: 'Error de carga' })).toEqual([
      'Monto: $10.000 → $12.000',
      'Motivo: Error de carga',
    ]);
    expect(describeAuditChange('membership.role', { role: 'BOARD' }, { role: 'TREASURER' })).toEqual(['Rol: Directiva → Tesorero']);
    expect(describeAuditChange('invitation.accept', null, null)).toEqual([]);
  });
});
