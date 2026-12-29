import { describe, expect, it } from 'vitest';
import {
  courseCreationAccess,
  courseCreationMode,
  courseKey,
  hasLink,
  maxGroupsAfterApproval,
  planRequestSchema,
  trialDaysLeft,
  trialEnd,
} from './course-creation.js';

const base = { isPlatformAdmin: false, mode: 'list', grant: null, revoked: false, createdGroups: 0 } as const;

describe('quién crea cursos', () => {
  it('el modo por defecto es el restrictivo', () => {
    for (const v of [undefined, '', 'true', 'Trial', 'trial ', 'open']) expect(courseCreationMode(v, true)).toBe('list');
    expect(courseCreationMode('trial', true)).toBe('trial');
    expect(courseCreationMode('unlimited', false)).toBe('unlimited');
    expect(courseCreationMode('unlimited', true)).toBe('list');
  });
  it('con la lista, sin permiso no crea', () => {
    expect(courseCreationAccess(base)).toMatchObject({ allowed: false, reason: 'NOT_AUTHORIZED' });
  });
  it('con la creación abierta, un curso por cuenta', () => {
    expect(courseCreationAccess({ ...base, mode: 'trial' })).toEqual({ allowed: true, limit: 1, used: 0, selfService: true });
    expect(courseCreationAccess({ ...base, mode: 'trial', createdGroups: 1 })).toMatchObject({ allowed: false, reason: 'LIMIT_REACHED' });
  });
  it('con el permiso revocado no crea ni el primero', () => {
    expect(courseCreationAccess({ ...base, mode: 'trial', revoked: true })).toMatchObject({ allowed: false, reason: 'NOT_AUTHORIZED' });
  });
  it('administrador de la plataforma y permiso sin tope', () => {
    expect(courseCreationAccess({ ...base, isPlatformAdmin: true, createdGroups: 40 })).toMatchObject({ allowed: true, limit: null });
    expect(courseCreationAccess({ ...base, grant: { maxGroups: null, source: 'manual' }, createdGroups: 9 }).allowed).toBe(true);
  });
  it('permiso con tope (base para planes)', () => {
    const grant = { maxGroups: 2, source: 'plan' as const };
    expect(courseCreationAccess({ ...base, mode: 'trial', grant, createdGroups: 1 })).toEqual({ allowed: true, limit: 2, used: 1, selfService: false });
    expect(courseCreationAccess({ ...base, mode: 'trial', grant, createdGroups: 2 })).toMatchObject({ allowed: false, reason: 'LIMIT_REACHED' });
  });
  it('aprobar siempre deja cupo para uno más', () => {
    expect(maxGroupsAfterApproval(undefined, 0)).toBe(1);
    expect(maxGroupsAfterApproval(1, 1)).toBe(2);
    expect(maxGroupsAfterApproval(5, 1)).toBe(5);
    expect(maxGroupsAfterApproval(null, 3)).toBeNull();
  });
});

describe('prueba y solicitudes', () => {
  it('60 días desde que se crea', () => {
    const end = trialEnd(new Date('2027-02-15T12:00:00Z'));
    expect(end.toISOString()).toBe('2027-04-16T12:00:00.000Z');
    expect(trialDaysLeft(end, new Date('2027-04-16T00:00:00Z'))).toBe(1);
    expect(trialDaysLeft(end, new Date('2027-04-17T00:00:00Z'))).toBe(0);
  });
  it('pedir otro curso exige un mensaje', () => {
    expect(planRequestSchema.safeParse({ kind: 'MORE_COURSES', message: ' ' }).success).toBe(false);
    expect(planRequestSchema.safeParse({ kind: 'PAID_PLAN', groupId: 'g' }).success).toBe(true);
    expect(planRequestSchema.safeParse({ kind: 'PAID_PLAN' }).success).toBe(false);
  });
});

describe('abuso', () => {
  it('detecta enlaces sin rechazar nombres reales', () => {
    for (const s of ['Gana en https://x.y', 'visita premio.com', 'www.algo', 'a@b', 'oferta.CL ya']) expect(hasLink(s), s).toBe(true);
    for (const s of ['3° Básico A', 'Colegio Sta. María', 'Liceo N.º 1', 'St. George’s', 'Kínder B - 2027', 'Esc. Rep. de Colombia']) expect(hasLink(s), s).toBe(false);
  });
  it('reconoce el mismo curso escrito distinto', () => {
    expect(courseKey('Colegio Los Róbles', '3° Básico A')).toBe(courseKey('colegio los robles ', '3 basico a'));
    expect(courseKey('Colegio X', '3 A')).not.toBe(courseKey('Colegio X', '3 B'));
  });
});
