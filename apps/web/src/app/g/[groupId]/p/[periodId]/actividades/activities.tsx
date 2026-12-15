'use client';

import { useCallback, useEffect, useState } from 'react';
import { ActivityStatusLabel, can, formatClp, Permission, type ActivityStatus, type Role } from '@colectia/domain';
import { AppShell } from '@/components/app-shell';
import { groupLinks } from '@/components/nav';
import { buttonGhost, buttonPrimary, buttonSecondary, Card, Dialog, Field, inputClass, Notice, parseClpInput } from '@/components/ui';
import { api } from '@/lib/api';

interface Activity {
  id: string;
  name: string;
  description: string | null;
  date: string | null;
  status: ActivityStatus;
  budget: number;
  spent: number;
  income: number;
  remaining: number;
  executionRate: number;
}
interface GroupItem {
  id: string;
  name: string;
  school: string;
  roles: Role[];
  periods: { id: string; year: number; status: string }[];
}

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace('.', '');

const statusStyle: Record<ActivityStatus, string> = {
  PLANNED: 'bg-primary-container text-on-primary-container',
  DONE: 'bg-secondary-container text-on-secondary-container',
  CANCELLED: 'bg-surface-container text-on-surface-variant',
};

export function Activities({ groupId, periodId }: { groupId: string; periodId: string }) {
  const [data, setData] = useState<{ a: Activity[]; g?: GroupItem } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(() => {
    Promise.all([api<Activity[]>(`/groups/${groupId}/periods/${periodId}/activities`), api<GroupItem[]>('/me/groups')])
      .then(([a, gs]) => setData({ a, g: gs.find((g) => g.id === groupId) }))
      .catch((e: Error) => setError(e.message));
  }, [groupId, periodId]);
  useEffect(load, [load]);

  const period = data?.g?.periods.find((p) => p.id === periodId);
  const canManage = period?.status === 'OPEN' && can(data?.g?.roles ?? [], Permission.ACTIVITIES_MANAGE);
  const totals = data?.a.filter((x) => x.status !== 'CANCELLED').reduce((t, x) => ({ budget: t.budget + x.budget, spent: t.spent + x.spent }), { budget: 0, spent: 0 });

  async function setStatus(id: string, status: ActivityStatus) {
    await api(`/groups/${groupId}/activities/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) });
    load();
  }

  return (
    <AppShell
      title="Actividades"
      context={data?.g ? { groupName: data.g.name, schoolName: data.g.school, year: period?.year, links: groupLinks(groupId, periodId, data.g.roles, 'actividades') } : undefined}
      actions={canManage && <button onClick={() => setCreating(true)} className={buttonPrimary}>+ Nueva actividad</button>}
    >
      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <p className="text-body-md text-on-surface-variant">Cargando…</p>}
      {totals && (
        <p className="text-body-md text-on-surface-variant tabular-nums">
          Presupuesto total {formatClp(totals.budget)} · Ejecutado {formatClp(totals.spent)}
        </p>
      )}
      {data?.a.length === 0 && <Notice>Aún no hay actividades. La directiva puede crearlas con su presupuesto; los egresos se asocian al registrarlos.</Notice>}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-gutter-md">
        {data?.a.map((x) => {
          const over = x.remaining < 0;
          return (
            <Card key={x.id} className="flex flex-col gap-gutter-sm">
              <header className="flex items-start justify-between gap-gutter-sm">
                <div>
                  <h2 className="font-headline font-semibold text-title-md text-on-surface">{x.name}</h2>
                  {x.date && <p className="text-label-sm font-normal text-on-surface-variant">{shortDate(x.date)}</p>}
                </div>
                <span className={`px-2.5 py-0.5 rounded-full text-label-sm whitespace-nowrap ${statusStyle[x.status]}`}>{ActivityStatusLabel[x.status]}</span>
              </header>
              {x.description && <p className="text-body-md text-on-surface-variant">{x.description}</p>}
              <div className="flex items-center justify-between text-body-md tabular-nums">
                <span className="text-on-surface">{formatClp(x.spent)} de {formatClp(x.budget)}</span>
                <span className={over ? 'text-error' : 'text-secondary'}>{x.executionRate.toLocaleString('es-CL')}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-surface-container overflow-hidden" role="progressbar" aria-valuenow={x.executionRate} aria-valuemin={0} aria-valuemax={100}>
                <div className={`h-full rounded-full ${over ? 'bg-error' : 'bg-secondary'}`} style={{ width: `${Math.min(x.executionRate, 100)}%` }} />
              </div>
              <p className={`text-label-sm ${over ? 'text-error' : 'text-on-surface-variant font-normal'} tabular-nums`}>
                {over ? `Sobre presupuesto por ${formatClp(-x.remaining)}` : `Disponible ${formatClp(x.remaining)}`}
                {x.income > 0 && ` · Recaudado para la actividad ${formatClp(x.income)}`}
              </p>
              {canManage && x.status === 'PLANNED' && (
                <div className="flex gap-1 pt-1">
                  <button onClick={() => setStatus(x.id, 'DONE')} className={buttonGhost}>Marcar realizada</button>
                  <button onClick={() => setStatus(x.id, 'CANCELLED')} className={`${buttonGhost} text-error!`}>Cancelar</button>
                </div>
              )}
            </Card>
          );
        })}
      </div>
      {creating && period && (
        <CreateActivity groupId={groupId} periodId={periodId} year={period.year} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); load(); }} />
      )}
    </AppShell>
  );
}

function CreateActivity({ groupId, periodId, year, onClose, onSaved }: { groupId: string; periodId: string; year: number; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState('');
  const [budget, setBudget] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const b = parseClpInput(budget);
      await api(`/groups/${groupId}/activities`, {
        method: 'POST',
        body: JSON.stringify({ periodId, name, description: description || undefined, date: date || undefined, budget: Number.isNaN(b) ? 0 : b }),
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Dialog title="Nueva actividad" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-gutter-md">
        <Field label="Nombre">
          <input required minLength={2} placeholder="Paseo fin de año" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Descripción (opcional)">
          <input placeholder="Bus y almuerzo para el curso" value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} />
        </Field>
        <div className="grid grid-cols-2 gap-gutter-md">
          <Field label="Fecha (opcional)">
            <input type="date" min={`${year}-01-01`} max={`${year}-12-31`} value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Presupuesto (CLP)">
            <input inputMode="numeric" placeholder="150.000" value={budget} onChange={(e) => setBudget(e.target.value)} className={`${inputClass} tabular-nums`} />
          </Field>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-gutter-sm">
          <button type="button" onClick={onClose} className={buttonSecondary}>Cancelar</button>
          <button disabled={busy} className={buttonPrimary}>{busy ? 'Creando…' : 'Crear actividad'}</button>
        </div>
      </form>
    </Dialog>
  );
}
