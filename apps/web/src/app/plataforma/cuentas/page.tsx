'use client';

import { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/app-shell';
import { buttonPrimary, buttonSecondary, Card, Dialog, Field, inputClass, Notice, rowTitle } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { Badge, fecha, platformContext, td, th } from '../shared';

interface Grant {
  id: string;
  email: string;
  name: string | null;
  maxGroups: number | null;
  used: number;
  note: string | null;
  createdAt: string;
  lastAccess: string | null;
}

/** Quién puede crear cursos (M-18) y cuánto ha usado de su tope (base de los planes). */
export default function PlataformaCuentasPage() {
  const [grants, setGrants] = useState<Grant[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(() => {
    api<Grant[]>('/platform/creators')
      .then(setGrants)
      .catch((e) => setError(e instanceof ApiError && e.status === 403 ? 'Esta sección es solo para la administración de Colectia.' : (e as Error).message));
  }, []);
  useEffect(load, [load]);

  async function revoke(g: Grant) {
    if (!window.confirm(`¿Quitar el permiso de crear cursos a ${g.email}? No podrá crear ninguno más. Los que ya creó no cambian.`)) return;
    try {
      await api(`/platform/creators/${g.id}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <AppShell
      title="Cuentas habilitadas"
      context={platformContext('cuentas')}
      actions={grants && <button onClick={() => setAdding(true)} className={buttonPrimary}>+ Habilitar cuenta</button>}
    >
      {adding && <GrantDialog onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />}
      {error && <Notice tone="error">{error}</Notice>}
      {!grants && !error && <p className="text-body-md text-on-surface-variant">Cargando…</p>}
      {grants && (
        <>
          <p className="text-body-md text-on-surface-variant">Cuentas con un tope propio de cursos. Tú y el resto de PLATFORM_ADMINS no tienen tope y no aparecen aquí. Si le quitas el permiso a una cuenta, no podrá crear ningún curso.</p>
          <Card className="p-0! overflow-hidden">
            {grants.length === 0 ? (
              <p className="p-gutter-md text-body-md text-on-surface-variant">Aún no habilitas a nadie.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="stack-table w-full md:min-w-[720px]">
                  <thead className="bg-surface-container-low">
                    <tr>
                      <th className={th}>Cuenta</th>
                      <th className={th}>Cursos creados</th>
                      <th className={th}>Habilitada</th>
                      <th className={th}>Último ingreso</th>
                      <th className={th}><span className="sr-only">Acciones</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant/40">
                    {grants.map((g) => (
                      <tr key={g.id}>
                        <td className={`${td} stack-full`}>
                          <p className={`${rowTitle} text-on-surface`}>{g.name?.trim() || g.email}</p>
                          {g.name && <p className="text-label-sm font-normal text-on-surface-variant">{g.email}</p>}
                          {g.note && <p className="text-label-sm font-normal text-on-surface-variant">{g.note}</p>}
                        </td>
                        <td data-label="Cursos creados" className={`${td} tabular-nums`}>
                          {g.maxGroups === null ? `${g.used} · sin tope` : `${g.used} de ${g.maxGroups}`}{' '}
                          {g.maxGroups !== null && g.used >= g.maxGroups && <Badge tone="warn">Tope</Badge>}
                        </td>
                        <td data-label="Habilitada" className={td}>{fecha(g.createdAt)}</td>
                        <td data-label="Último ingreso" className={td}>{g.lastAccess ? fecha(g.lastAccess) : <span className="text-on-surface-variant">Nunca</span>}</td>
                        <td className={`${td} stack-full text-right`}>
                          <button type="button" onClick={() => revoke(g)} className={buttonSecondary}>Quitar</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </AppShell>
  );
}

function GrantDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({ email: '', maxGroups: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/platform/creators', {
        method: 'POST',
        body: JSON.stringify({ email: form.email, maxGroups: form.maxGroups ? Number(form.maxGroups) : null, note: form.note || undefined }),
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Dialog title="Habilitar cuenta" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-gutter-md">
        <p className="text-body-md text-on-surface-variant">Quien entre con ese correo podrá crear cursos hasta el máximo que indiques, contando los que ya creó.</p>
        <Field label="Correo">
          <input required autoFocus type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Máximo de cursos (opcional)" hint="Vacío = sin tope.">
          <input inputMode="numeric" pattern="[0-9]*" value={form.maxGroups} onChange={(e) => setForm({ ...form, maxGroups: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Nota (opcional)">
          <input maxLength={200} placeholder="Directiva 3° Básico A, Colegio Los Robles" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className={inputClass} />
        </Field>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-gutter-sm">
          <button type="button" onClick={onClose} className={buttonSecondary}>Cancelar</button>
          <button disabled={busy} className={buttonPrimary}>{busy ? 'Guardando…' : 'Habilitar'}</button>
        </div>
      </form>
    </Dialog>
  );
}
