'use client';

import { useEffect, useState } from 'react';
import { AppShell } from '@/components/app-shell';
import { buttonPrimary, buttonSecondary, Card, Field, inputClass, Notice } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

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
        {!grants && !error && <p className="text-body-md text-on-surface-variant">Cargando…</p>}
      </div>
    </AppShell>
  );
}
