'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { RoleLabel, type Role } from '@colectia/domain';
import { AppShell } from '@/components/app-shell';
import { buttonPrimary, buttonSecondary, Card, Dialog, Field, inputClass, Notice, parseClpInput } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

interface CreationAccess {
  allowed: boolean;
  reason?: 'NOT_AUTHORIZED' | 'LIMIT_REACHED';
  limit: number | null;
  used: number;
}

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
  const [creating, setCreating] = useState(false);
  const [access, setAccess] = useState<CreationAccess | null>(null);

  useEffect(() => {
    api<CreationAccess>('/me/course-creation').then(setAccess).catch(() => setAccess(null));
    api<GroupItem[]>('/me/groups')
      .then(setGroups)
      .catch((e) => setError({ message: e.message, auth: e instanceof ApiError && e.status === 401 }));
  }, []);

  return (
    <AppShell title="Mis cursos" actions={groups && access?.allowed && <button onClick={() => setCreating(true)} className={buttonPrimary}>+ Crear curso</button>}>
      {creating && <CreateGroupDialog onClose={() => setCreating(false)} />}
      {error && (
        <Notice tone="error">
          {error.auth ? 'Inicia sesión para continuar.' : error.message}{' '}
          {error.auth && <Link href="/login" className="underline">Ingresar</Link>}
        </Notice>
      )}
      {!groups && !error && <p className="text-body-md text-on-surface-variant">Cargando…</p>}
      {groups?.length === 0 && (
        <Notice>
          {access?.allowed
            ? 'Aún no perteneces a ningún curso. Crea uno con «+ Crear curso», o pide una invitación a la tesorería de tu curso.'
            : 'Aún no perteneces a ningún curso. Pide una invitación a la tesorería de tu curso. Si eres de la directiva y quieres crear uno, pide acceso al equipo de Colectia.'}
        </Notice>
      )}
      {groups && groups.length > 0 && access?.reason === 'LIMIT_REACHED' && (
        <Notice>Ya creaste {access.used} {access.used === 1 ? 'curso' : 'cursos'}, el máximo de tu cuenta.</Notice>
      )}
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

function CreateGroupDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [form, setForm] = useState({ schoolName: '', commune: '', groupName: '', year: String(new Date().getFullYear() + 1), opening: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const opening = parseClpInput(form.opening);
      const res = await api<{ groupId: string; periodId: string }>('/groups', {
        method: 'POST',
        body: JSON.stringify({
          schoolName: form.schoolName,
          commune: form.commune || undefined,
          groupName: form.groupName,
          year: Number(form.year),
          openingBalance: Number.isNaN(opening) ? 0 : opening,
        }),
      });
      router.push(`/g/${res.groupId}/miembros`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Dialog title="Crear curso" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-gutter-md">
        <Field label="Establecimiento">
          <input required minLength={2} placeholder="Colegio Los Robles" value={form.schoolName} onChange={set('schoolName')} className={inputClass} />
        </Field>
        <div className="grid grid-cols-2 gap-gutter-md">
          <Field label="Curso">
            <input required minLength={2} placeholder="4° Básico B" value={form.groupName} onChange={set('groupName')} className={inputClass} />
          </Field>
          <Field label="Comuna (opcional)">
            <input placeholder="Ñuñoa" value={form.commune} onChange={set('commune')} className={inputClass} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-gutter-md">
          <Field label="Año académico">
            <input required inputMode="numeric" value={form.year} onChange={set('year')} className={inputClass} />
          </Field>
          <Field label="Fondo inicial (CLP)" hint="Lo que traspasa la directiva anterior.">
            <input inputMode="numeric" placeholder="0" value={form.opening} onChange={set('opening')} className={`${inputClass} tabular-nums`} />
          </Field>
        </div>
        <Notice>Quedarás como administrador. Luego podrás agregar familias e invitar a tesorería, directiva y apoderados.</Notice>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-gutter-sm">
          <button type="button" onClick={onClose} className={buttonSecondary}>Cancelar</button>
          <button disabled={busy} className={buttonPrimary}>{busy ? 'Creando…' : 'Crear curso'}</button>
        </div>
      </form>
    </Dialog>
  );
}
