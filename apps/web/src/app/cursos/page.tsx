'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { RoleLabel, type Role } from '@colectia/domain';
import { AppShell } from '@/components/app-shell';
import { Card, Notice } from '@/components/ui';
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
  const [error, setError] = useState<{ message: string; auth: boolean } | null>(null);

  useEffect(() => {
    api<GroupItem[]>('/me/groups')
      .then(setGroups)
      .catch((e) => setError({ message: e.message, auth: e instanceof ApiError && e.status === 401 }));
  }, []);

  return (
    <AppShell title="Mis cursos">
      {error && (
        <Notice tone="error">
          {error.auth ? 'Inicia sesión para continuar.' : error.message}{' '}
          {error.auth && <Link href="/login" className="underline">Ingresar</Link>}
        </Notice>
      )}
      {!groups && !error && <p className="text-body-md text-on-surface-variant">Cargando…</p>}
      {groups?.length === 0 && <Notice>Aún no perteneces a ningún curso. Pide una invitación a la tesorería de tu curso.</Notice>}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
        {groups?.map((g) => (
          <Card key={g.id} className="flex flex-col gap-gutter-sm">
            <div>
              <p className="text-label-sm text-primary">{g.roles.map((r) => RoleLabel[r]).join(' · ')}</p>
              <h2 className="font-headline font-semibold text-title-md text-on-surface">{g.name}</h2>
              <p className="text-body-md text-on-surface-variant">{g.school}</p>
            </div>
            <div className="flex flex-wrap gap-gutter-sm">
              {g.periods.map((p) => (
                <Link
                  key={p.id}
                  href={`/g/${g.id}/p/${p.id}`}
                  className="px-3 py-1.5 rounded-full bg-primary-container text-on-primary-container text-label-lg hover:opacity-90"
                >
                  Período {p.year}
                  {p.status === 'CLOSED' ? ' · cerrado' : ''}
                </Link>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </AppShell>
  );
}
