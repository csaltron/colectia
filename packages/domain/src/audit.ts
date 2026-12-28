import { formatClp } from './money.js';

/**
 * Bitácora: textos legibles para cada acción registrada en AuditLog.
 * La API guarda códigos ("movement.void"); la pantalla muestra estas frases.
 */
export const AUDIT_CATEGORIES = {
  movements: 'Movimientos',
  contributions: 'Cuotas y pagos',
  activities: 'Actividades',
  members: 'Miembros y familias',
  course: 'Curso y período',
  views: 'Consultas de comprobantes',
} as const;
export type AuditCategory = keyof typeof AUDIT_CATEGORIES;

export const AUDIT_ACTIONS: Record<string, { label: string; category: AuditCategory }> = {
  'movement.create': { label: 'Registró un movimiento', category: 'movements' },
  'movement.void': { label: 'Anuló un movimiento', category: 'movements' },
  'receipt.upload': { label: 'Adjuntó un comprobante', category: 'movements' },
  'plan.create': { label: 'Creó un cobro', category: 'contributions' },
  'plan.void': { label: 'Anuló un cobro completo', category: 'contributions' },
  'plan.addFamilies': { label: 'Sumó familias a un cobro', category: 'contributions' },
  'contribution.update': { label: 'Corrigió una cuota', category: 'contributions' },
  'contribution.void': { label: 'Anuló una cuota', category: 'contributions' },
  'contribution.exempt': { label: 'Eximió una cuota', category: 'contributions' },
  'contribution.unexempt': { label: 'Quitó la exención de una cuota', category: 'contributions' },
  'payment-report.create': { label: 'Informó un pago', category: 'contributions' },
  'payment-report.approve': { label: 'Validó un pago informado', category: 'contributions' },
  'payment-report.reject': { label: 'Rechazó un pago informado', category: 'contributions' },
  'reminders.send': { label: 'Envió recordatorios de cuotas', category: 'contributions' },
  'activity.create': { label: 'Creó una actividad', category: 'activities' },
  'activity.update': { label: 'Editó una actividad', category: 'activities' },
  'activity.status': { label: 'Cambió el estado de una actividad', category: 'activities' },
  'family.create': { label: 'Creó una familia', category: 'members' },
  'family.rename': { label: 'Renombró una familia', category: 'members' },
  'family.import': { label: 'Importó familias desde planilla', category: 'members' },
  'invitation.create': { label: 'Invitó a una persona', category: 'members' },
  'invitation.revoke': { label: 'Canceló una invitación', category: 'members' },
  'invitation.accept': { label: 'Aceptó una invitación', category: 'members' },
  'membership.remove': { label: 'Quitó a un miembro', category: 'members' },
  'membership.role': { label: 'Cambió el rol de un miembro', category: 'members' },
  'family.anonymize': { label: 'Eliminó los datos de una familia', category: 'members' },
  'account.delete': { label: 'Eliminó su cuenta', category: 'members' },
  'group.create': { label: 'Creó el curso', category: 'course' },
  'period.create': { label: 'Abrió un período', category: 'course' },
  'period.close': { label: 'Cerró el período', category: 'course' },
  'receipt.view': { label: 'Vio un comprobante', category: 'views' },
  'payment-report.view': { label: 'Vio el respaldo de un pago informado', category: 'views' },
};

export function auditActionLabel(action: string): string {
  return AUDIT_ACTIONS[action]?.label ?? action;
}

export function auditActionsIn(category: AuditCategory): string[] {
  return Object.entries(AUDIT_ACTIONS)
    .filter(([, v]) => v.category === category)
    .map(([k]) => k);
}

const ROLE: Record<string, string> = { ADMIN: 'Administrador', TREASURER: 'Tesorero', BOARD: 'Directiva', GUARDIAN: 'Apoderado' };
const STATUS: Record<string, string> = { PLANNED: 'Planificada', DONE: 'Realizada', CANCELLED: 'Cancelada' };
type J = Record<string, unknown> | null | undefined;
const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
const num = (v: unknown) => (typeof v === 'number' ? v : undefined);
const clp = (v: unknown) => (num(v) !== undefined ? formatClp(num(v)!) : undefined);
const date = (v: unknown) => {
  const s = str(v);
  if (!s) return undefined;
  const d = new Date(s.length === 10 ? `${s}T00:00:00Z` : s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace('.', '');
};
const change = (label: string, a: string | undefined, b: string | undefined) => (a !== undefined && b !== undefined && a !== b ? `${label}: ${a} → ${b}` : undefined);

/** Detalle del cambio (antes → después, motivo) a partir de lo guardado. Vacío si no hay nada útil que mostrar. */
export function describeAuditChange(action: string, before: J, after: J): string[] {
  const b = before ?? {};
  const a = after ?? {};
  const out: (string | undefined)[] = [];
  switch (action) {
    case 'movement.create':
      out.push(clp(a.amount), date(a.occurredOn));
      break;
    case 'movement.void':
    case 'contribution.void':
      out.push(str(a.voidReason) && `Motivo: ${a.voidReason}`);
      break;
    case 'plan.create':
      out.push(str(a.concept), clp(a.amount) && `${clp(a.amount)} por familia`, num(a.generated) !== undefined ? `${a.generated} cuota(s)` : undefined);
      break;
    case 'plan.void':
      out.push(num(a.voided) !== undefined ? `${a.voided} cuota(s) anuladas` : undefined, str(a.reason) && `Motivo: ${a.reason}`);
      break;
    case 'plan.addFamilies':
      out.push(
        str(a.concept),
        Array.isArray(a.families) ? (a.families as string[]).join(', ') : undefined,
        num(a.generated) !== undefined ? `${a.generated} cuota(s)` : undefined,
      );
      break;
    case 'contribution.update':
      out.push(change('Monto', clp(b.expectedAmount), clp(a.expectedAmount)), change('Vencimiento', date(b.dueDate), date(a.dueDate)), str(a.reason) && `Motivo: ${a.reason}`);
      break;
    case 'contribution.exempt':
    case 'contribution.unexempt':
      out.push(str(a.exemptReason) && `Motivo: ${a.exemptReason}`);
      break;
    case 'payment-report.create':
      out.push(clp(a.amount), date(a.paidOn) && `pagado el ${date(a.paidOn)}`);
      break;
    case 'payment-report.reject':
      out.push(str(a.reason) && `Motivo: ${a.reason}`);
      break;
    case 'reminders.send':
      out.push(num(a.families) !== undefined ? `${a.families} familia(s)` : undefined, num(a.emails) !== undefined ? `${a.emails} correo(s)` : undefined);
      break;
    case 'activity.create':
      out.push(clp(a.budget) && `Presupuesto ${clp(a.budget)}`);
      break;
    case 'activity.update':
      out.push(change('Nombre', str(b.name), str(a.name)), change('Presupuesto', clp(b.budget), clp(a.budget)), change('Fecha', date(b.date) ?? (b.date === null ? 'sin fecha' : undefined), date(a.date) ?? (a.date === null ? 'sin fecha' : undefined)));
      break;
    case 'activity.status':
      out.push(change('Estado', STATUS[str(b.status) ?? ''], STATUS[str(a.status) ?? '']));
      break;
    case 'family.rename':
      out.push(change('Nombre', str(b.displayName), str(a.displayName)));
      break;
    case 'family.import':
      out.push(num(a.created) !== undefined ? `${a.created} familia(s) creadas` : undefined, num(a.invited) !== undefined ? `${a.invited} invitación(es)` : undefined);
      break;
    case 'invitation.create':
    case 'invitation.revoke':
      out.push(ROLE[str(a.role) ?? '']);
      break;
    case 'membership.remove':
      out.push(ROLE[str(b.role) ?? '']);
      break;
    case 'membership.role':
      out.push(change('Rol', ROLE[str(b.role) ?? ''], ROLE[str(a.role) ?? '']));
      break;
    case 'period.create':
      out.push(num(a.year) !== undefined ? `Año ${a.year}` : undefined, clp(a.openingBalance) && `saldo inicial ${clp(a.openingBalance)}`);
      break;
    case 'period.close':
      out.push(clp(a.finalBalance) && `Saldo final ${clp(a.finalBalance)}`);
      break;
  }
  return out.filter((x): x is string => !!x);
}
