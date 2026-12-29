import { z } from 'zod';

/**
 * Quién puede crear cursos (M-18, decisión de Carlos 2026-12-18).
 * Fase 1: solo correos autorizados por un administrador de la plataforma.
 * Después: el mismo permiso puede venir de un plan de suscripción con tope de cursos
 * (source = 'plan'); la regla no cambia, solo quién escribe el permiso.
 */
export type CreatorGrantSource = 'manual' | 'plan';

export interface CreatorGrant {
  /** null = sin tope. */
  maxGroups: number | null;
  source: CreatorGrantSource;
}

export type CourseCreationDenial = 'NOT_AUTHORIZED' | 'LIMIT_REACHED';

export interface CourseCreationAccess {
  allowed: boolean;
  reason?: CourseCreationDenial;
  /** null = sin tope. */
  limit: number | null;
  used: number;
}

export function courseCreationAccess(input: { isPlatformAdmin: boolean; grant: CreatorGrant | null; createdGroups: number }): CourseCreationAccess {
  const used = input.createdGroups;
  if (input.isPlatformAdmin) return { allowed: true, limit: null, used };
  if (!input.grant) return { allowed: false, reason: 'NOT_AUTHORIZED', limit: 0, used };
  const limit = input.grant.maxGroups;
  if (limit !== null && used >= limit) return { allowed: false, reason: 'LIMIT_REACHED', limit, used };
  return { allowed: true, limit, used };
}

export const CourseCreationDenialMessage: Record<CourseCreationDenial, string> = {
  NOT_AUTHORIZED: 'Tu cuenta no está habilitada para crear cursos. Solicita acceso en «Mis cursos».',
  LIMIT_REACHED: 'Llegaste al máximo de cursos que puedes crear con tu cuenta.',
};

/** Solicitud de una persona registrada para poder crear su curso. La aprueba la administración de Colectia. */
export const courseRequestSchema = z.object({
  schoolName: z.string().trim().min(2, 'Escribe el nombre del colegio.').max(120),
  groupName: z.string().trim().min(2, 'Escribe el nombre del curso.').max(60),
  position: z.string().trim().min(2, 'Escribe tu cargo en la directiva.').max(60),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[\d\s()-]{8,20}$/, 'Revisa el teléfono: solo números, por ejemplo +56 9 1234 5678.')
    .optional(),
});
export type CourseRequestInput = z.infer<typeof courseRequestSchema>;

export const reviewCourseRequestSchema = z.object({ decision: z.enum(['APPROVE', 'REJECT']) });

export type CourseRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

/**
 * Cada solicitud aprobada vale por un curso. El tope cuenta los cursos ya creados (si antes tuvo
 * un permiso que se revocó), porque si no la persona quedaría aprobada y sin cupo.
 */
export const approvedMaxGroups = (createdGroups: number) => createdGroups + 1;
