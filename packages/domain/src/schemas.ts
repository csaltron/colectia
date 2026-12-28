import { z } from 'zod';
import { MovementType } from './movements.js';
import { Role } from './permissions.js';
import { familyNameSchema } from './family-name.js';

/** Monto en CLP: entero positivo. Tope de 100 millones para atrapar errores de tipeo. */
export const clpSchema = z.number().int().positive().max(100_000_000);

export const ContributionKind = {
  MONTHLY: 'MONTHLY',
  ANNUAL: 'ANNUAL',
  EXTRAORDINARY: 'EXTRAORDINARY',
  VOLUNTARY: 'VOLUNTARY',
} as const;
export type ContributionKind = (typeof ContributionKind)[keyof typeof ContributionKind];

const isoDate = z.iso.date();

export const createContributionPlanSchema = z.object({
  periodId: z.string().min(1),
  concept: z.string().trim().min(2).max(120),
  kind: z.enum(ContributionKind),
  amount: clpSchema,
  /** Un vencimiento por cuota. Una cuota mensual de marzo a diciembre = 10 fechas. */
  dueDates: z.array(isoDate).min(1).max(12),
  /** Familias a las que aplica; vacío = todas las familias del curso. */
  familyIds: z.array(z.string()).default([]),
});
export type CreateContributionPlanInput = z.infer<typeof createContributionPlanSchema>;

/** Categoría con que se muestran los pagos de cuotas, que no llevan categoría propia. */
export const CONTRIBUTION_PAYMENT_LABEL = 'Pago de aporte';
export const MOVEMENTS_PAGE_SIZE = 25;
export const MOVEMENT_SORTS = ['date-desc', 'date-asc', 'amount-desc', 'amount-asc'] as const;
export type MovementSort = (typeof MOVEMENT_SORTS)[number];

/** Página, filtros y orden de la lista de movimientos. Llega como query string. */
export const listMovementsSchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(MOVEMENTS_PAGE_SIZE),
  sort: z.enum(MOVEMENT_SORTS).default('date-desc'),
  type: z.enum(MovementType).optional(),
  /** Mes "AAAA-MM". */
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
  /** Desde esta fecha, inclusive. */
  since: isoDate.optional(),
  /** Nombre visible de la categoría; CONTRIBUTION_PAYMENT_LABEL para los pagos de cuotas. */
  category: z.string().min(1).max(120).optional(),
  /** Id de una actividad, o "any" para cualquier movimiento con actividad. */
  activity: z.string().min(1).max(40).optional(),
  family: z.string().min(1).max(40).optional(),
});
export type ListMovementsInput = z.infer<typeof listMovementsSchema>;

/** Sumar familias a un cobro ya creado (p. ej. una familia que llegó después). */
export const addPlanFamiliesSchema = z.object({
  familyIds: z.array(z.string().min(1)).min(1).max(200),
  /** Vencimientos del cobro que se le asignan; el resto no se genera. */
  dueDates: z.array(isoDate).min(1).max(12),
});
export type AddPlanFamiliesInput = z.infer<typeof addPlanFamiliesSchema>;

export const createMovementSchema = z
  .object({
    periodId: z.string().min(1),
    type: z.enum(MovementType),
    amount: clpSchema,
    occurredOn: isoDate,
    description: z.string().trim().min(3).max(300),
    categoryId: z.string().min(1).optional(),
    contributionId: z.string().min(1).optional(),
    activityId: z.string().min(1).optional(),
  })
  .refine((m) => m.categoryId || m.contributionId, {
    message: 'Un movimiento debe tener categoría o estar asociado a un aporte.',
    path: ['categoryId'],
  })
  .refine((m) => !(m.type === MovementType.EXPENSE && m.contributionId), {
    message: 'Un egreso no puede asociarse a un aporte.',
    path: ['contributionId'],
  });
export type CreateMovementInput = z.infer<typeof createMovementSchema>;

export const voidMovementSchema = z.object({
  reason: z.string().trim().min(5).max(300),
});

/** Motivo obligatorio para anular una cuota o un cobro completo: queda en la bitácora. */
export const voidContributionSchema = z.object({
  reason: z.string().trim().min(5).max(300),
});

/** Corregir monto o vencimiento de una cuota sin pagos. */
export const updateContributionSchema = z
  .object({
    expectedAmount: clpSchema.optional(),
    dueDate: isoDate.optional(),
    reason: z.string().trim().min(5).max(300),
  })
  .refine((u) => u.expectedAmount !== undefined || u.dueDate !== undefined, {
    message: 'Indica el nuevo monto o el nuevo vencimiento.',
    path: ['expectedAmount'],
  });
export type UpdateContributionInput = z.infer<typeof updateContributionSchema>;

/** Eximir una cuota (con motivo) o quitarle la exención. */
export const exemptContributionSchema = z
  .object({
    exempt: z.boolean(),
    reason: z.string().trim().max(300).optional(),
  })
  .refine((e) => !e.exempt || (e.reason ?? '').length >= 5, {
    message: 'Indica el motivo de la exención (mínimo 5 caracteres).',
    path: ['reason'],
  });
export type ExemptContributionInput = z.infer<typeof exemptContributionSchema>;

export const inviteMemberSchema = z.object({
  email: z.email().toLowerCase(),
  role: z.enum(Role),
  familyId: z.string().optional(),
});
export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;

/**
 * Versión vigente de la política de privacidad (apps/web/content/legal/privacidad.md). Se guarda con
 * cada consentimiento al aceptar una invitación. Cambiarla no vuelve a pedirlo a quien ya aceptó.
 */
export const PRIVACY_POLICY_VERSION = '2026-12-28-borrador';

/** Versión vigente de los términos de uso (apps/web/content/legal/terminos.md). Su aceptación aún no se registra. */
export const TERMS_VERSION = '2026-12-28-borrador';

export const createGroupSchema = z.object({
  schoolName: z.string().trim().min(2).max(120),
  commune: z.string().trim().max(80).optional(),
  groupName: z.string().trim().min(2).max(60),
  year: z.number().int().min(2024).max(2100),
  openingBalance: z.number().int().min(0).max(100_000_000).default(0),
});
export type CreateGroupInput = z.infer<typeof createGroupSchema>;

export const createPeriodSchema = z.object({
  year: z.number().int().min(2024).max(2100),
  openingBalance: z.number().int().min(0).max(100_000_000).default(0),
});

export const createFamilySchema = z.object({
  displayName: familyNameSchema,
});

/** Renombrar una familia: mismo formato que al crearla. */
export const renameFamilySchema = createFamilySchema;

/** Cambiar el rol de un miembro de la directiva (el apoderado se invita con su familia). */
export const changeRoleSchema = z.object({
  role: z.enum(['ADMIN', 'TREASURER', 'BOARD']),
});

/** Nombre de la propia cuenta, visible en todos los cursos del usuario. */
export const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(80),
});

/** Preferencias de interfaz guardadas en la cuenta (iguales en todos los dispositivos). */
export const ACTIVITIES_VIEWS = ['cards', 'list'] as const;
export type ActivitiesView = (typeof ACTIVITIES_VIEWS)[number];
export const userPreferencesSchema = z.object({
  activitiesView: z.enum(ACTIVITIES_VIEWS).optional(),
});
export type UserPreferences = z.infer<typeof userPreferencesSchema>;
/** Lee lo guardado sin fallar: ignora claves desconocidas o valores inválidos. */
export function readUserPreferences(raw: unknown): UserPreferences {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: UserPreferences = {};
  if (ACTIVITIES_VIEWS.includes(obj.activitiesView as ActivitiesView)) out.activitiesView = obj.activitiesView as ActivitiesView;
  return out;
}

export const acceptInvitationSchema = z.object({
  token: z.string().min(20),
  name: z.string().trim().min(2).max(80),
  acceptPrivacy: z.literal(true, { message: 'Debes aceptar la política de privacidad para unirte.' }),
});

export const ActivityStatus = { PLANNED: 'PLANNED', DONE: 'DONE', CANCELLED: 'CANCELLED' } as const;
export type ActivityStatus = (typeof ActivityStatus)[keyof typeof ActivityStatus];
export const ActivityStatusLabel: Record<ActivityStatus, string> = { PLANNED: 'Planificada', DONE: 'Realizada', CANCELLED: 'Cancelada' };

export const createActivitySchema = z.object({
  periodId: z.string().min(1),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).optional(),
  date: isoDate.optional(),
  budget: z.number().int().min(0).max(100_000_000).default(0),
});
export type CreateActivityInput = z.infer<typeof createActivitySchema>;

/** Editar una actividad planificada: nombre, descripción, fecha y presupuesto. */
export const updateActivitySchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).optional(),
  date: isoDate.nullable().optional(),
  budget: z.number().int().min(0).max(100_000_000),
});
export type UpdateActivityInput = z.infer<typeof updateActivitySchema>;

/**
 * Pago informado por un apoderado. Llega como multipart, así que el monto viene como texto.
 * No es dinero hasta que tesorería lo aprueba.
 */
export const reportPaymentSchema = z.object({
  contributionId: z.string().min(1),
  amount: z.coerce.number().pipe(clpSchema),
  paidOn: isoDate,
  note: z.string().trim().max(300).optional(),
});
export type ReportPaymentInput = z.infer<typeof reportPaymentSchema>;

export const PaymentReportStatus = { PENDING: 'PENDING', APPROVED: 'APPROVED', REJECTED: 'REJECTED' } as const;
export type PaymentReportStatus = (typeof PaymentReportStatus)[keyof typeof PaymentReportStatus];
export const PaymentReportStatusLabel: Record<PaymentReportStatus, string> = {
  PENDING: 'Por revisar',
  APPROVED: 'Aprobado',
  REJECTED: 'Rechazado',
};

export const reviewPaymentReportSchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('APPROVE') }),
  z.object({ decision: z.literal('REJECT'), reason: z.string().trim().min(5).max(300) }),
]);
export type ReviewPaymentReportInput = z.infer<typeof reviewPaymentReportSchema>;

export const reminderSettingsSchema = z.object({ enabled: z.boolean() });
