import { DomainError } from './errors.js';

export const Role = {
  ADMIN: 'ADMIN',
  TREASURER: 'TREASURER',
  BOARD: 'BOARD',
  GUARDIAN: 'GUARDIAN',
} as const;
export type Role = (typeof Role)[keyof typeof Role];

export const RoleLabel: Record<Role, string> = {
  ADMIN: 'Administrador',
  TREASURER: 'Tesorero',
  BOARD: 'Directiva',
  GUARDIAN: 'Apoderado',
};

/** Qué puede hacer cada rol, en una frase. Se muestra al invitar y en la ayuda. */
export const RoleDescription: Record<Role, string> = {
  ADMIN: 'Configura el curso, invita y quita miembros, corrige familias y cuotas, y es el único que cierra el período.',
  TREASURER: 'Registra ingresos y egresos con comprobante, crea y corrige cobros, valida los pagos que informan las familias y envía la rendición.',
  BOARD: 'Organiza actividades y su presupuesto, y revisa todas las finanzas sin modificarlas.',
  GUARDIAN: 'Ve las finanzas del curso y las cuotas de su familia, e informa sus pagos.',
};

export const Permission = {
  GROUP_MANAGE: 'group:manage',
  MEMBERS_MANAGE: 'members:manage',
  PERIOD_MANAGE: 'period:manage',
  CONTRIBUTIONS_MANAGE: 'contributions:manage',
  MOVEMENTS_WRITE: 'movements:write',
  MOVEMENTS_READ: 'movements:read',
  RECEIPTS_READ: 'receipts:read',
  ACTIVITIES_MANAGE: 'activities:manage',
  REPORTS_GENERATE: 'reports:generate',
  REPORTS_READ: 'reports:read',
  CONTRIBUTIONS_READ_ALL: 'contributions:read-all',
  CONTRIBUTIONS_READ_OWN: 'contributions:read-own',
  AUDIT_READ: 'audit:read',
  /** Informar un pago propio con su comprobante, para que tesorería lo valide. */
  PAYMENTS_REPORT: 'payments:report',
} as const;
export type Permission = (typeof Permission)[keyof typeof Permission];

const P = Permission;

/**
 * Matriz de permisos según la sección 4 del PRD. La API la verifica en cada
 * endpoint; la web solo la usa para esconder botones.
 */
export const RolePermissions: Record<Role, readonly Permission[]> = {
  ADMIN: Object.values(P),
  TREASURER: [
    P.CONTRIBUTIONS_MANAGE,
    P.MOVEMENTS_WRITE,
    P.MOVEMENTS_READ,
    P.RECEIPTS_READ,
    P.REPORTS_GENERATE,
    P.REPORTS_READ,
    P.CONTRIBUTIONS_READ_ALL,
    P.CONTRIBUTIONS_READ_OWN,
    P.AUDIT_READ,
  ],
  BOARD: [
    P.MOVEMENTS_READ,
    P.RECEIPTS_READ,
    P.ACTIVITIES_MANAGE,
    P.REPORTS_READ,
    P.CONTRIBUTIONS_READ_ALL,
    P.CONTRIBUTIONS_READ_OWN,
    P.AUDIT_READ,
  ],
  // [Suposición] El apoderado ve movimientos y comprobantes del curso (transparencia,
  // PRD 5.7) pero solo los aportes de su propia familia, no los de otras.
  GUARDIAN: [P.MOVEMENTS_READ, P.RECEIPTS_READ, P.REPORTS_READ, P.CONTRIBUTIONS_READ_OWN, P.PAYMENTS_REPORT],
};

/** Un usuario puede tener varios roles en un mismo curso (p. ej. tesorero y apoderado). */
export function can(roles: readonly Role[], permission: Permission): boolean {
  return roles.some((r) => RolePermissions[r].includes(permission));
}

export function assertCan(roles: readonly Role[], permission: Permission): void {
  if (!can(roles, permission)) {
    throw new DomainError('FORBIDDEN', 'No tienes permiso para esta acción.');
  }
}
