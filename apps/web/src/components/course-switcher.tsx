'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Menu, menuItem } from './menu';

interface GroupItem {
  id: string;
  name: string;
  school: string;
  periods: { id: string; year: number; status: string }[];
}

/** Período al que se entra al cambiar de curso: el abierto o, si no hay, el más reciente. */
function entryHref(g: GroupItem) {
  const sorted = [...g.periods].sort((a, b) => b.year - a.year);
  const p = sorted.find((x) => x.status === 'OPEN') ?? sorted[0];
  return p ? `/g/${g.id}/p/${p.id}` : `/g/${g.id}/miembros`;
}

/**
 * Selector de curso y período en la barra lateral. Reemplaza al antiguo enlace "Mis cursos":
 * cambiar de curso no es ir a una sección, es cambiar el contexto de todas ellas.
 */
export function CourseSwitcher({
  groupId,
  periodId,
  groupName,
  schoolName,
  year,
}: {
  groupId: string;
  periodId?: string;
  groupName?: string;
  schoolName?: string;
  year?: number;
}) {
  const [groups, setGroups] = useState<GroupItem[]>([]);
  useEffect(() => {
    api<GroupItem[]>('/me/groups').then(setGroups).catch(() => setGroups([]));
  }, []);

  const current = groups.find((g) => g.id === groupId);
  const others = groups.filter((g) => g.id !== groupId);
  const periods = [...(current?.periods ?? [])].sort((a, b) => b.year - a.year);

  return (
    <Menu
      label="Cambiar de curso o período"
      align="left"
      width="w-72"
      buttonClass="w-full text-left rounded-md bg-surface-container-low border border-outline-variant/50 p-3 flex items-start justify-between gap-2 hover:border-primary/50 transition-colors duration-[120ms]"
      trigger={(open) => (
        <>
          <span className="flex flex-col gap-1 min-w-0">
            <span className="text-label-sm text-primary truncate">{groupName}</span>
            {schoolName && <span className="text-body-md text-on-surface truncate">{schoolName}</span>}
            {year && <span className="text-label-sm text-on-surface-variant">Período académico {year}</span>}
          </span>
          <svg aria-hidden="true" viewBox="0 0 24 24" className={`h-4 w-4 mt-0.5 shrink-0 text-on-surface-variant transition-transform duration-[120ms] ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </>
      )}
    >
      {(close) => (
        <>
          {periods.length > 1 && (
            <>
              <p className="px-2 pt-1 text-label-sm text-on-surface-variant">Períodos de {current?.name}</p>
              {periods.map((p) => (
                <Link
                  key={p.id}
                  role="menuitem"
                  href={`/g/${groupId}/p/${p.id}`}
                  onClick={close}
                  aria-current={p.id === periodId ? 'true' : undefined}
                  className={`${menuItem} ${p.id === periodId ? 'bg-primary-container text-on-primary-container' : ''}`}
                >
                  Período {p.year}
                  {p.status === 'CLOSED' ? ' · cerrado' : ''}
                </Link>
              ))}
              <div className="border-t border-outline-variant/40 my-1" />
            </>
          )}
          {others.length > 0 && (
            <>
              <p className="px-2 pt-1 text-label-sm text-on-surface-variant">Otros cursos</p>
              {others.map((g) => (
                <Link key={g.id} role="menuitem" href={entryHref(g)} onClick={close} className={`${menuItem} flex flex-col`}>
                  <span className="text-label-lg">{g.name}</span>
                  <span className="text-label-sm font-normal text-on-surface-variant">{g.school}</span>
                </Link>
              ))}
              <div className="border-t border-outline-variant/40 my-1" />
            </>
          )}
          <Link role="menuitem" href="/cursos" onClick={close} className={`${menuItem} text-primary`}>
            Ver todos mis cursos
          </Link>
        </>
      )}
    </Menu>
  );
}
