import { describe, expect, it } from 'vitest';
import { courseCreationAccess } from './course-creation.js';

describe('courseCreationAccess', () => {
  it('sin permiso no crea cursos', () => {
    expect(courseCreationAccess({ isPlatformAdmin: false, grant: null, createdGroups: 0 })).toMatchObject({ allowed: false, reason: 'NOT_AUTHORIZED' });
  });
  it('el administrador de la plataforma no tiene tope', () => {
    expect(courseCreationAccess({ isPlatformAdmin: true, grant: null, createdGroups: 40 })).toEqual({ allowed: true, limit: null, used: 40 });
  });
  it('permiso sin tope', () => {
    expect(courseCreationAccess({ isPlatformAdmin: false, grant: { maxGroups: null, source: 'manual' }, createdGroups: 9 }).allowed).toBe(true);
  });
  it('permiso con tope (base para planes)', () => {
    const grant = { maxGroups: 2, source: 'plan' as const };
    expect(courseCreationAccess({ isPlatformAdmin: false, grant, createdGroups: 1 })).toEqual({ allowed: true, limit: 2, used: 1 });
    expect(courseCreationAccess({ isPlatformAdmin: false, grant, createdGroups: 2 })).toMatchObject({ allowed: false, reason: 'LIMIT_REACHED' });
  });
});
