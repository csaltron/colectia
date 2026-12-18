'use client';

import { useEffect, useState } from 'react';
import { AppShell } from '@/components/app-shell';
import { buttonPrimary, buttonSecondary, Card, Field, inputClass, Notice } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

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

interface Grant {
  id: string;
  email: string;
  maxGroups: number | null;
  source: string;
  note: string | null;
  createdAt: string;
}

/**
 * Administración de la plataforma (no de un curso): quién puede crear cursos (M-18).
 * Solo la ven los correos de PLATFORM_ADMINS. El tope por cuenta es la base de los planes.
 */
export default function PlataformaPage() {
  const [grants, setGrants] = useState<Grant[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ email: '', maxGroups: '', note: '' });
  const [busy, setBusy] = useState(false);

  function load() {
    return api<Grant[]>('/platform/creators')
      .then(setGrants)
      .catch((e) => setError(e instanceof ApiError && e.status === 403 ? 'Esta sección es solo para la administración de Colectia.' : (e as Error).message));
  }

  useEffect(() => {
    api<Grant[]>('/platform/creators')
      .then(setGrants)
      .catch((e) => setError(e instanceof ApiError && e.status === 403 ? 'Esta sección es solo para la administración de Colectia.' : (e as Error).message));
  }, []);

  async function grant(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/platform/creators', {
        method: 'POST',
        body: JSON.stringify({
          email: form.email,
          maxGroups: form.maxGroups ? Number(form.maxGroups) : null,
          note: form.note || undefined,
        }),
      });
      setForm({ email: '', maxGroups: '', note: '' });
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function revoke(g: Grant) {
    if (!window.confirm(`¿Quitar el permiso de crear cursos a ${g.email}? Los cursos que ya creó no cambian.`)) return;
    try {
      await api(`/platform/creators/${g.id}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <AppShell title="Administrar Colectia">
      <div className="flex flex-col gap-gutter-lg max-w-3xl">
        {error && <Notice tone="error">{error}</Notice>}
        {grants && (
          <>
            <Card className="flex flex-col gap-gutter-md">
              <div>
                <h2 className="font-headline font-semibold text-title-md text-on-surface">Habilitar a alguien para crear cursos</h2>
                <p className="text-body-md text-on-surface-variant">Quien entre con ese correo verá «+ Crear curso». El resto debe pedir una invitación.</p>
              </div>
              <form onSubmit={grant} className="flex flex-col gap-gutter-md">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
                  <Field label="Correo">
                    <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputClass} />
                  </Field>
                  <Field label="Máximo de cursos (opcional)" hint="Vacío = sin tope.">
                    <input inputMode="numeric" pattern="[0-9]*" value={form.maxGroups} onChange={(e) => setForm({ ...form, maxGroups: e.target.value })} className={inputClass} />
                  </Field>
                </div>
                <Field label="Nota (opcional)">
                  <input maxLength={200} placeholder="Directiva 3° Básico A, Colegio Los Robles" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className={inputClass} />
                </Field>
                <div className="flex justify-end">
                  <button disabled={busy} className={buttonPrimary}>{busy ? 'Guardando…' : 'Habilitar'}</button>
                </div>
              </form>
            </Card>
            <Card className="flex flex-col gap-gutter-sm">
              <h2 className="font-headline font-semibold text-title-md text-on-surface">Cuentas habilitadas</h2>
              {grants.length === 0 && <p className="text-body-md text-on-surface-variant">Nadie más que la administración puede crear cursos.</p>}
              <ul className="divide-y divide-outline-variant/40">
                {grants.map((g) => (
                  <li key={g.id} className="py-gutter-sm flex items-center justify-between gap-gutter-md">
                    <div className="min-w-0">
                      <p className="text-label-lg text-on-surface truncate">{g.email}</p>
                      <p className="text-label-sm font-normal text-on-surface-variant">
                        {g.maxGroups === null ? 'Sin tope' : `Hasta ${g.maxGroups} ${g.maxGroups === 1 ? 'curso' : 'cursos'}`}
                        {g.note ? ` · ${g.note}` : ''}
                      </p>
                    </div>
                    <button type="button" onClick={() => revoke(g)} className={buttonSecondary}>Quitar</button>
                  </li>
                ))}
              </ul>
            </Card>
          </>
        )}
        {grants && <CourseList />}
        {!grants && !error && <p className="text-body-md text-on-surface-variant">Cargando…</p>}
      </div>
    </AppShell>
  );
}

const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });
const persona = (p: { email: string; name: string | null }) => p.name?.trim() || p.email;

/** Todos los cursos, solo con datos de operación (M-41). Sin montos ni familias por nombre. */
function CourseList() {
  const [groups, setGroups] = useState<PlatformGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');

  useEffect(() => {
    api<PlatformGroup[]>('/platform/groups').then(setGroups).catch((e: Error) => setError(e.message));
  }, []);

  const term = q.trim().toLowerCase();
  const shown = groups?.filter(
    (g) => !term || [g.name, g.school, g.creator?.email ?? '', ...g.admins.map((a) => a.email)].some((v) => v.toLowerCase().includes(term)),
  );

  return (
    <Card className="flex flex-col gap-gutter-md">
      <div className="flex flex-wrap items-end justify-between gap-gutter-sm">
        <div>
          <h2 className="font-headline font-semibold text-title-md text-on-surface">Cursos {groups ? `(${groups.length})` : ''}</h2>
          <p className="text-body-md text-on-surface-variant">Solo datos de operación. Las finanzas de cada curso las ve únicamente su directiva.</p>
        </div>
        <input type="search" placeholder="Buscar curso, colegio o correo" value={q} onChange={(e) => setQ(e.target.value)} className={`${inputClass} sm:max-w-64`} />
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {!groups && !error && <p className="text-body-md text-on-surface-variant">Cargando…</p>}
      {shown && shown.length === 0 && <p className="text-body-md text-on-surface-variant">Sin resultados.</p>}
      <ul className="divide-y divide-outline-variant/40">
        {shown?.map((g) => (
          <li key={g.id} className="py-gutter-sm flex flex-col gap-1">
            <div className="flex flex-wrap items-baseline justify-between gap-gutter-sm">
              <p className="text-label-lg text-on-surface">
                {g.name} <span className="font-normal text-on-surface-variant">· {g.school}{g.commune ? `, ${g.commune}` : ''}</span>
              </p>
              <p className="text-label-sm font-normal text-on-surface-variant">
                {g.period ? `Período ${g.period.year}${g.period.status === 'CLOSED' ? ' cerrado' : ''}` : 'Sin período'} · {g.families} {g.families === 1 ? 'familia' : 'familias'} · {g.members} {g.members === 1 ? 'miembro' : 'miembros'}
              </p>
            </div>
            <p className="text-label-sm font-normal text-on-surface-variant">
              Creado el {fecha(g.createdAt)}{g.creator ? ` por ${persona(g.creator)}` : ''} ·{' '}
              {g.admins.length === 0 ? (
                <span className="text-error">sin administrador</span>
              ) : (
                <>Administra: {g.admins.map(persona).join(', ')}</>
              )}
              {g.admins.length === 1 && <span className="text-on-surface-variant"> (único)</span>}
            </p>
            <p className="text-label-sm font-normal text-on-surface-variant/70 select-all">{g.id}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
