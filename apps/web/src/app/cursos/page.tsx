'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { RoleLabel, type Role } from '@colectia/domain';
import { api, ApiError } from '@/lib/api';

interface GroupItem {
  id: string;
  name: string;
  school: string;
  roles: Role[];
  periods: { id: string; year: number; status: string }[];
}

export default function CursosPage() {
  const [groups, setGroups] = useState<GroupItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<GroupItem[]>('/me/groups')
      .then(setGroups)
      .catch((e) => setError(e instanceof ApiError && e.status === 401 ? 'Inicia sesión para continuar.' : e.message));
  }, []);

  if (error) return <p className="text-red-600">{error} <Link href="/login" className="underline">Ingresar</Link></p>;
  if (!groups) return <p>Cargando…</p>;
  if (groups.length === 0) return <p>Aún no perteneces a ningún curso. Pide una invitación a tu directiva.</p>;

  return (
    <section className="space-y-3">
      <h1 className="text-xl font-semibold">Mis cursos</h1>
      <ul className="space-y-2">
        {groups.map((g) => (
          <li key={g.id} className="rounded border bg-white p-4">
            <div className="font-medium">{g.name}</div>
            <div className="text-sm text-slate-600">
              {g.school} · {g.roles.map((r) => RoleLabel[r]).join(', ')}
            </div>
            <div className="mt-2 flex gap-2">
              {g.periods.map((p) => (
                <Link key={p.id} href={`/g/${g.id}/p/${p.id}`} className="rounded bg-slate-100 px-2 py-1 text-sm">
                  {p.year} {p.status === 'CLOSED' ? '(cerrado)' : ''}
                </Link>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
