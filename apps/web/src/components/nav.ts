import { can, Permission, type Role } from '@colectia/domain';

export type Section = 'resumen' | 'actividades' | 'rendicion' | 'miembros' | 'bitacora';

/** Enlaces de la barra lateral de un curso según rol. */
export function groupLinks(groupId: string, periodId: string | undefined, roles: Role[], active: Section) {
  const links: { href: string; label: string; active?: boolean; menu?: boolean }[] = [];
  if (periodId) {
    links.push({ href: `/g/${groupId}/p/${periodId}`, label: 'Resumen financiero', active: active === 'resumen' });
    links.push({ href: `/g/${groupId}/p/${periodId}/actividades`, label: 'Actividades', active: active === 'actividades' });
    links.push({ href: `/g/${groupId}/p/${periodId}/rendicion`, label: 'Rendición', active: active === 'rendicion' });
  }
  if (can(roles, Permission.MEMBERS_MANAGE)) {
    links.push({ href: `/g/${groupId}/miembros`, label: 'Miembros y familias', active: active === 'miembros' });
  }
  if (can(roles, Permission.AUDIT_READ)) {
    links.push({ href: `/g/${groupId}/bitacora`, label: 'Bitácora', active: active === 'bitacora', menu: true });
  }
  return links;
}
