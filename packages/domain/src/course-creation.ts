import { z } from 'zod';

/**
 * Quién puede crear cursos.
 * - Con permiso (M-18): lo que diga su tope. Lo otorga la administración de la plataforma y después
 *   podrá venir de un plan de suscripción (source = 'plan').
 * - Sin permiso: con la creación abierta (modo 'trial'), un primer curso con prueba gratis
 *   (decisión de Carlos 2026-12-29). Con la lista ('list'), ninguno.
 * - Con el permiso revocado: ninguno, en cualquier modo.
 */
export type CreatorGrantSource = 'manual' | 'plan';

export interface CreatorGrant {
  /** null = sin tope. */
  maxGroups: number | null;
  source: CreatorGrantSource;
}

/** 'unlimited' es solo para desarrollo y pruebas. */
export type CourseCreationMode = 'list' | 'trial' | 'unlimited';

/** El modo por defecto es el restrictivo: una variable vacía o mal escrita nunca abre la creación. */
export function courseCreationMode(value: string | undefined, production: boolean): CourseCreationMode {
  if (value === 'trial') return 'trial';
  if (value === 'unlimited' && !production) return 'unlimited';
  return 'list';
}

export type CourseCreationDenial = 'NOT_AUTHORIZED' | 'LIMIT_REACHED';

export interface CourseCreationAccess {
  allowed: boolean;
  reason?: CourseCreationDenial;
  /** null = sin tope. */
  limit: number | null;
  used: number;
  /** Sin permiso otorgado: es el curso de prueba que tiene cualquier cuenta. */
  selfService: boolean;
}

/** Cursos que una cuenta crea por sí sola, sin permiso. */
export const SELF_SERVICE_GROUPS = 1;

export function courseCreationAccess(input: {
  isPlatformAdmin: boolean;
  mode: CourseCreationMode;
  grant: CreatorGrant | null;
  /** Tuvo un permiso y se le quitó. */
  revoked: boolean;
  createdGroups: number;
}): CourseCreationAccess {
  const used = input.createdGroups;
  if (input.isPlatformAdmin || input.mode === 'unlimited') return { allowed: true, limit: null, used, selfService: false };
  const selfService = !input.grant && input.mode === 'trial' && !input.revoked;
  if (!input.grant && !selfService) return { allowed: false, reason: 'NOT_AUTHORIZED', limit: 0, used, selfService };
  const limit = input.grant ? input.grant.maxGroups : SELF_SERVICE_GROUPS;
  if (limit !== null && used >= limit) return { allowed: false, reason: 'LIMIT_REACHED', limit, used, selfService };
  return { allowed: true, limit, used, selfService };
}

export const CourseCreationDenialMessage: Record<CourseCreationDenial, string> = {
  NOT_AUTHORIZED: 'Tu cuenta no está habilitada para crear cursos. Pide acceso en «Mis cursos».',
  LIMIT_REACHED: 'Llegaste al máximo de cursos que puedes crear con tu cuenta. Pide otro en «Mis cursos».',
};

// ---------- Prueba y precio (términos de uso, sección 8) ----------

export const TRIAL_DAYS = 60;
export const ANNUAL_PRICE_CLP = 25_000;
/** Cursos fundadores: gratis siempre. Decisión de Carlos 2026-12-28. */
export const MAX_FOUNDER_GROUPS = 2;

const DAY_MS = 24 * 60 * 60 * 1000;

export const trialEnd = (createdAt: Date) => new Date(createdAt.getTime() + TRIAL_DAYS * DAY_MS);

/** Días que quedan de prueba, contando el actual. 0 si ya terminó. */
export const trialDaysLeft = (trialEndsAt: Date, now: Date) => Math.max(0, Math.ceil((trialEndsAt.getTime() - now.getTime()) / DAY_MS));

// ---------- Solicitudes a Colectia ----------

export const PlanRequestKindLabel = { MORE_COURSES: 'Crear un curso', PAID_PLAN: 'Plan de pago' } as const;
export type PlanRequestKind = keyof typeof PlanRequestKindLabel;
export type PlanRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

const message = z.string().trim().max(400);
export const planRequestSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('MORE_COURSES'), message: message.min(10, 'Cuéntanos qué curso quieres crear y tu cargo en la directiva.') }),
  z.object({ kind: z.literal('PAID_PLAN'), groupId: z.string().min(1), message: message.optional() }),
]);
export type PlanRequestInput = z.infer<typeof planRequestSchema>;

export const reviewPlanRequestSchema = z.object({ decision: z.enum(['APPROVE', 'REJECT']) });

/**
 * Tope tras aprobar un curso más. Cuenta los cursos ya creados, porque si no la persona
 * podría quedar aprobada y sin cupo.
 */
export function maxGroupsAfterApproval(current: number | null | undefined, createdGroups: number): number | null {
  return current === null ? null : Math.max(current ?? 0, createdGroups + 1);
}

// ---------- Abuso ----------

/**
 * Tope de invitaciones, por curso y por cuenta. Cada invitación es un correo a alguien que quizás
 * no conoce Colectia: sin tope, cualquiera podría usarla para enviar correo no deseado.
 */
export const INVITATION_LIMITS = [
  { days: 1, max: 60 },
  { days: 30, max: 200 },
] as const;

const LINK = /https?:|\/\/|www\.|@|[a-z0-9-]\.(cl|com|net|org|info|xyz|link|site|online|top|ly|io)\b/i;
/** ¿Trae un enlace o un correo? Los nombres de curso y persona viajan en correos a terceros. */
export const hasLink = (s: string) => LINK.test(s);
export const NO_LINKS_MESSAGE = 'Escribe solo el nombre, sin enlaces ni correos.';

/** Para detectar cursos repetidos: mismo colegio y curso, sin importar mayúsculas, tildes ni signos. */
export const courseKey = (school: string, group: string) =>
  `${school} ${group}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
