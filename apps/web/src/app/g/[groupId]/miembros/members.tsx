'use client';

import { useCallback, useEffect, useState } from 'react';
import { RoleLabel, type Role } from '@colectia/domain';
import { AppShell, type ShellContext } from '@/components/app-shell';
import { buttonGhost, buttonPrimary, Card, Field, inputClass, Notice } from '@/components/ui';
import { api } from '@/lib/api';
import { groupLinks } from '@/components/nav';

interface Family {
  id: string;
  displayName: string;
  active: boolean;
}
interface Overview {
  families: Family[];
  memberships: { id: string; role: Role; user: { email: string; name: string | null }; family: { displayName: string } | null }[];
  invitations: { id: string; email: string; role: Role; familyId: string | null; expiresAt: string }[];
}
interface GroupItem {
  id: string;
  name: string;
  school: string;
  roles: Role[];
  periods: { id: string; year: number; status: string }[];
}

const th = 'px-gutter-md py-2.5 text-label-sm text-on-surface-variant text-left';
const td = 'px-gutter-md py-2.5 text-body-md';

export function Members({ groupId }: { groupId: string }) {
  const [data, setData] = useState<{ o: Overview; g?: GroupItem } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    Promise.all([api<Overview>(`/groups/${groupId}/admin`), api<GroupItem[]>('/me/groups')])
      .then(([o, gs]) => setData({ o, g: gs.find((g) => g.id === groupId) }))
      .catch((e: Error) => setError(e.message));
  }, [groupId]);
  useEffect(load, [load]);

  const period = data?.g?.periods.find((p) => p.status === 'OPEN') ?? data?.g?.periods[0];
  const context: ShellContext | undefined = data?.g && {
    groupName: data.g.name,
    schoolName: data.g.school,
    year: period?.year,
    links: groupLinks(groupId, period?.id, data.g.roles, 'miembros'),
  };

  return (
    <AppShell title="Miembros y familias" context={context || undefined}>
      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <p className="text-body-md text-on-surface-variant">Cargando…</p>}
      {data && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md items-start">
          <div className="lg:col-span-5 flex flex-col gap-gutter-md">
            <Families groupId={groupId} families={data.o.families} onChange={load} />
          </div>
          <div className="lg:col-span-7 flex flex-col gap-gutter-md">
            <Invite groupId={groupId} families={data.o.families.filter((f) => f.active)} onChange={load} />
            <MemberList o={data.o} />
          </div>
        </div>
      )}
    </AppShell>
  );
}

function Families({ groupId, families, onChange }: { groupId: string; families: Family[]; onChange: () => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api(`/groups/${groupId}/families`, { method: 'POST', body: JSON.stringify({ displayName: name }) });
      setName('');
      onChange();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function toggle(f: Family) {
    await api(`/groups/${groupId}/families/${f.id}/active`, { method: 'POST', body: JSON.stringify({ active: !f.active }) });
    onChange();
  }

  return (
    <Card className="flex flex-col gap-gutter-md">
      <header>
        <h2 className="font-headline font-semibold text-title-md text-on-surface">Familias ({families.filter((f) => f.active).length})</h2>
        <p className="text-body-md text-on-surface-variant">Unidad de cobro de las cuotas. Solo un nombre visible: no se guardan RUT ni datos de los estudiantes.</p>
      </header>
      <form onSubmit={add} className="flex gap-gutter-sm">
        <input required minLength={2} placeholder="Familia Pérez" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        <button className={buttonPrimary}>Agregar</button>
      </form>
      {error && <Notice tone="error">{error}</Notice>}
      <ul className="divide-y divide-outline-variant/40">
        {families.length === 0 && <li className="py-2 text-body-md text-on-surface-variant">Aún no hay familias.</li>}
        {families.map((f) => (
          <li key={f.id} className="py-2 flex items-center justify-between">
            <span className={f.active ? 'text-body-md text-on-surface' : 'text-body-md text-on-surface-variant line-through'}>{f.displayName}</span>
            <button onClick={() => toggle(f)} className={buttonGhost}>{f.active ? 'Desactivar' : 'Reactivar'}</button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Invite({ groupId, families, onChange }: { groupId: string; families: Family[]; onChange: () => void }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('GUARDIAN');
  const [familyId, setFamilyId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLink(null);
    try {
      const res = await api<{ devLink?: string }>(`/groups/${groupId}/invitations`, {
        method: 'POST',
        body: JSON.stringify({ email, role, familyId: role === 'GUARDIAN' ? familyId || undefined : undefined }),
      });
      setLink(res.devLink ?? null);
      setEmail('');
      onChange();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Card className="flex flex-col gap-gutter-md">
      <header>
        <h2 className="font-headline font-semibold text-title-md text-on-surface">Invitar</h2>
        <p className="text-body-md text-on-surface-variant">La persona recibe un enlace válido por 14 días. Al aceptarlo, acepta la política de privacidad.</p>
      </header>
      <form onSubmit={submit} className="flex flex-col gap-gutter-md">
        <Field label="Correo electrónico">
          <input required type="email" placeholder="apoderado@correo.cl" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
        </Field>
        <div className="grid grid-cols-2 gap-gutter-md">
          <Field label="Rol">
            <select value={role} onChange={(e) => setRole(e.target.value as Role)} className={inputClass}>
              {(['GUARDIAN', 'TREASURER', 'BOARD', 'ADMIN'] as Role[]).map((r) => (
                <option key={r} value={r}>{RoleLabel[r]}</option>
              ))}
            </select>
          </Field>
          {role === 'GUARDIAN' && (
            <Field label="Familia">
              <select required value={familyId} onChange={(e) => setFamilyId(e.target.value)} className={inputClass}>
                <option value="">Selecciona</option>
                {families.map((f) => (
                  <option key={f.id} value={f.id}>{f.displayName}</option>
                ))}
              </select>
            </Field>
          )}
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end">
          <button className={buttonPrimary}>Crear invitación</button>
        </div>
      </form>
      {link && (
        <Notice>
          Invitación creada. Mientras no haya envío de correo, comparte este enlace:{' '}
          <a href={link} className="break-all text-primary underline">{link}</a>
        </Notice>
      )}
    </Card>
  );
}

function MemberList({ o }: { o: Overview }) {
  return (
    <Card className="p-0! overflow-hidden">
      <header className="px-gutter-lg pt-gutter-lg pb-gutter-md">
        <h2 className="font-headline font-semibold text-title-md text-on-surface">Miembros</h2>
      </header>
      <div className="relative overflow-x-auto">
        <table className="w-full">
          <thead className="bg-surface-container-low border-y border-outline-variant/60">
            <tr>
              <th className={th}>Persona</th>
              <th className={th}>Rol</th>
              <th className={th}>Familia</th>
            </tr>
          </thead>
          <tbody>
            {o.memberships.map((m) => (
              <tr key={m.id} className="border-b border-outline-variant/40 last:border-0">
                <td className={td}>
                  <div className="text-on-surface">{m.user.name ?? m.user.email}</div>
                  {m.user.name && <div className="text-label-sm font-normal text-on-surface-variant">{m.user.email}</div>}
                </td>
                <td className={td}>{RoleLabel[m.role]}</td>
                <td className={`${td} text-on-surface-variant`}>{m.family?.displayName ?? '—'}</td>
              </tr>
            ))}
            {o.invitations.map((i) => (
              <tr key={i.id} className="border-b border-outline-variant/40 last:border-0 bg-surface-container-low/60">
                <td className={`${td} text-on-surface-variant`}>{i.email}</td>
                <td className={td}>{RoleLabel[i.role]}</td>
                <td className={td}>
                  <span className="px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container text-label-sm">Invitación pendiente</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
