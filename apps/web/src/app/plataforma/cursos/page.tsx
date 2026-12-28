'use client';

import { useEffect, useState } from 'react';
import { AppShell } from '@/components/app-shell';
import { Card, inputClass, Notice, rowTitle } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { Badge, Chip, fecha, persona, platformContext, td, th } from '../shared';

interface PlatformGroup {
  id: string;
  name: string;
  school: string;
  commune: string | null;
  createdAt: string;
  creator: { email: string; name: string | null } | null;
  admins: { email: string; name: string | null }[];
  members: number;
  families: number;
  period: { year: number; status: string } | null;
}

type Filter = 'all' | 'single' | 'none';

/**
 * Todos los cursos, solo con datos de operación (M-41). Sin montos ni nombres de familias:
 * las finanzas las ve únicamente la directiva de cada curso.
 */
export default function PlataformaCursosPage() {
  const [groups, setGroups] = useState<PlatformGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    api<PlatformGroup[]>('/platform/groups')
      .then(setGroups)
      .catch((e) => setError(e instanceof ApiError && e.status === 403 ? 'Esta sección es solo para la administración de Colectia.' : (e as Error).message));
  }, []);

  const term = q.trim().toLowerCase();
  const count = (f: Filter) => groups?.filter((g) => (f === 'all' ? true : f === 'single' ? g.admins.length === 1 : g.admins.length === 0)).length ?? 0;
  const shown = groups
    ?.filter((g) => (filter === 'single' ? g.admins.length === 1 : filter === 'none' ? g.admins.length === 0 : true))
    .filter((g) => !term || [g.name, g.school, g.commune ?? '', g.creator?.email ?? '', ...g.admins.map((a) => a.email)].some((v) => v.toLowerCase().includes(term)));

  async function copy(id: string) {
    await navigator.clipboard.writeText(id).catch(() => undefined);
    setCopied(id);
    setTimeout(() => setCopied(null), 1500);
  }

  return (
    <AppShell title="Cursos" context={platformContext('cursos')}>
      {error && <Notice tone="error">{error}</Notice>}
      {!groups && !error && <p className="text-body-md text-on-surface-variant">Cargando…</p>}
      {groups && (
        <>
          <p className="text-body-md text-on-surface-variant">Solo datos de operación. Las finanzas de cada curso las ve únicamente su directiva.</p>
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <div className="flex flex-wrap gap-gutter-sm">
              <Chip active={filter === 'all'} onClick={() => setFilter('all')}>Todos · {count('all')}</Chip>
              <Chip active={filter === 'single'} onClick={() => setFilter('single')}>Un solo administrador · {count('single')}</Chip>
              <Chip active={filter === 'none'} onClick={() => setFilter('none')}>Sin administrador · {count('none')}</Chip>
            </div>
            <input type="search" aria-label="Buscar" placeholder="Buscar curso, colegio o correo" value={q} onChange={(e) => setQ(e.target.value)} className={`${inputClass} sm:max-w-72`} />
          </div>
          <Card className="p-0! overflow-hidden">
            {shown?.length === 0 ? (
              <p className="p-gutter-md text-body-md text-on-surface-variant">Sin resultados.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="stack-table w-full md:min-w-[960px]">
                  <thead className="bg-surface-container-low">
                    <tr>
                      <th className={`${th} min-w-48`}>Curso</th>
                      <th className={th}>Administración</th>
                      <th className={th}>Correo</th>
                      <th className={`${th} text-right`}>Familias</th>
                      <th className={`${th} text-right`}>Miembros</th>
                      <th className={th}>Período</th>
                      <th className={th}>Creado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant/40">
                    {shown?.map((g) => (
                      <tr key={g.id} className="hover:bg-surface-container-lowest">
                        <td className={`${td} stack-full`}>
                          <p className={`${rowTitle} text-on-surface`}>{g.name}</p>
                          <p className="text-label-sm font-normal text-on-surface-variant">{g.school}{g.commune ? `, ${g.commune}` : ''}</p>
                          <button type="button" onClick={() => copy(g.id)} className="mt-1 text-label-sm font-normal text-primary hover:underline">
                            {copied === g.id ? 'Id copiado' : 'Copiar id'}
                          </button>
                        </td>
                        <td data-label="Administración" className={`${td} stack-full`}>
                          {g.admins.length === 0 ? (
                            <Badge tone="error">Sin administrador</Badge>
                          ) : (
                            <div className="flex flex-col gap-1">
                              {g.admins.map((a) => (
                                a.name ? (
                                  <span key={a.email} className="text-body-md text-on-surface">{a.name}</span>
                                ) : (
                                  <span key={a.email} className="text-body-md text-on-surface-variant italic">Sin nombre</span>
                                )
                              ))}
                              {g.admins.length === 1 && <span><Badge tone="warn">Único</Badge></span>}
                            </div>
                          )}
                        </td>
                        <td data-label="Correo" className={`${td} stack-full`}>
                          {g.admins.length === 0 ? (
                            <span className="text-on-surface-variant">—</span>
                          ) : (
                            <div className="flex flex-col gap-1">
                              {g.admins.map((a) => (
                                <span key={a.email} className="text-body-md text-on-surface-variant md:whitespace-nowrap">{a.email}</span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td data-label="Familias" className={`${td} text-right tabular-nums`}>{g.families}</td>
                        <td data-label="Miembros" className={`${td} text-right tabular-nums`}>{g.members}</td>
                        <td data-label="Período" className={td}>
                          {g.period ? (
                            <>
                              {g.period.year} {g.period.status === 'CLOSED' && <Badge tone="neutral">Cerrado</Badge>}
                            </>
                          ) : (
                            <span className="text-on-surface-variant">—</span>
                          )}
                        </td>
                        <td data-label="Creado" className={`${td} stack-full`}>
                          <p>{fecha(g.createdAt)}</p>
                          {g.creator && <p className="text-label-sm font-normal text-on-surface-variant" title={g.creator.email}>por {persona(g.creator)}</p>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <p className="text-label-sm font-normal text-on-surface-variant">¿Un curso quedó sin quien lo gestione? Sigue el procedimiento de soporte (docs/soporte.md) con el id del curso.</p>
        </>
      )}
    </AppShell>
  );
}
