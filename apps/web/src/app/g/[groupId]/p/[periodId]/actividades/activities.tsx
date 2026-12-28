'use client';

import { useCallback, useEffect, useState } from 'react';
import { ActivityStatusLabel, can, formatClp, Permission, type ActivitiesView, type ActivityStatus, type Role } from '@colectia/domain';
import { AppShell } from '@/components/app-shell';
import { groupLinks } from '@/components/nav';
import { buttonGhost, buttonPrimary, buttonSecondary, Card, Dialog, Field, inputClass, Notice, parseClpInput, rowTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { MovementDialog } from '../forms';

interface ActivityMovement {
  id: string;
  type: 'INCOME' | 'EXPENSE';
  amount: number;
  status: 'CONFIRMED' | 'VOIDED';
  occurredOn: string;
  description: string;
}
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
  movements: ActivityMovement[];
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

type Tab = 'active' | ActivityStatus;
const tabs: [Tab, string][] = [
  ['active', 'Activas'],
  ['PLANNED', 'Planificadas'],
  ['DONE', 'Realizadas'],
  ['CANCELLED', 'Canceladas'],
];

function Stat({ label, value, tone = 'text-on-surface', hint }: { label: string; value: string; tone?: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      <span className="text-label-sm text-on-surface-variant">{label}</span>
      <span className={`font-headline font-semibold text-title-md tabular-nums ${tone}`}>{value}</span>
      {hint && <span className="text-label-sm font-normal text-on-surface-variant tabular-nums">{hint}</span>}
    </div>
  );
}

export function Activities({ groupId, periodId }: { groupId: string; periodId: string }) {
  const [data, setData] = useState<{ a: Activity[]; g?: GroupItem } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Activity | null>(null);
  const [moving, setMoving] = useState<{ kind: 'INCOME' | 'EXPENSE'; activityId: string } | null>(null);
  const [balance, setBalance] = useState(0);
  const [tab, setTab] = useState<Tab>('active');
  const [view, setView] = useState<ActivitiesView>('cards');
  const [openId, setOpenId] = useState<string | null>(null);

  // La vista elegida se guarda en la cuenta: es la misma en el computador y en el teléfono.
  useEffect(() => {
    api<{ preferences?: { activitiesView?: ActivitiesView } }>('/auth/me')
      .then((me) => me.preferences?.activitiesView && setView(me.preferences.activitiesView))
      .catch(() => undefined);
  }, []);
  function chooseView(v: ActivitiesView) {
    setView(v);
    api('/auth/me/preferences', { method: 'POST', body: JSON.stringify({ activitiesView: v }) }).catch(() => undefined);
  }

  const load = useCallback(() => {
    Promise.all([
      api<Activity[]>(`/groups/${groupId}/periods/${periodId}/activities`),
      api<GroupItem[]>('/me/groups'),
      api<{ balance: number }>(`/groups/${groupId}/periods/${periodId}/summary`).catch(() => ({ balance: 0 })),
    ])
      .then(([a, gs, sum]) => {
        setData({ a, g: gs.find((g) => g.id === groupId) });
        setBalance(sum.balance);
      })
      .catch((e: Error) => setError(e.message));
  }, [groupId, periodId]);
  useEffect(load, [load]);

  const period = data?.g?.periods.find((p) => p.id === periodId);
  const open = period?.status === 'OPEN';
  const canManage = open && can(data?.g?.roles ?? [], Permission.ACTIVITIES_MANAGE);
  const canMove = open && can(data?.g?.roles ?? [], Permission.MOVEMENTS_WRITE);

  const active = data?.a.filter((x) => x.status !== 'CANCELLED') ?? [];
  const totals = active.reduce((t, x) => ({ budget: t.budget + x.budget, spent: t.spent + x.spent, income: t.income + x.income }), { budget: 0, spent: 0, income: 0 });
  const rate = totals.budget ? Math.round((totals.spent / totals.budget) * 1000) / 10 : 0;
  const visible = (data?.a ?? []).filter((x) => (tab === 'active' ? x.status !== 'CANCELLED' : x.status === tab));
  const count = (t: Tab) => (data?.a ?? []).filter((x) => (t === 'active' ? x.status !== 'CANCELLED' : x.status === t)).length;

  async function setStatus(x: Activity, status: ActivityStatus) {
    if (status === 'CANCELLED' && !window.confirm(`¿Cancelar "${x.name}"? Sus movimientos se conservan.`)) return;
    try {
      await api(`/groups/${groupId}/activities/${x.id}/status`, { method: 'POST', body: JSON.stringify({ status }) });
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <AppShell
      title="Actividades"
      context={data?.g ? { groupId, periodId, groupName: data.g.name, schoolName: data.g.school, year: period?.year, links: groupLinks(groupId, periodId, data.g.roles, 'actividades') } : undefined}
      actions={canManage && <button onClick={() => setCreating(true)} className={buttonPrimary}>+ Nueva actividad</button>}
    >
      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <p className="text-body-md text-on-surface-variant">Cargando…</p>}

      {data && data.a.length > 0 && (
        <section aria-label="Resumen de actividades" className="grid grid-cols-2 lg:grid-cols-4 gap-gutter-md">
          <Card className="flex flex-col gap-1">
            <h2 className="text-label-lg text-on-surface-variant">Presupuesto</h2>
            <p className="font-headline font-semibold text-headline-md text-on-surface tabular-nums">{formatClp(totals.budget)}</p>
            <p className="text-label-sm font-normal text-on-surface-variant">{active.length} actividad(es) activas</p>
          </Card>
          <Card className="flex flex-col gap-1">
            <h2 className="text-label-lg text-on-surface-variant">Gastado</h2>
            <p className="font-headline font-semibold text-headline-md text-error tabular-nums">{formatClp(totals.spent)}</p>
            <p className="text-label-sm font-normal text-on-surface-variant tabular-nums">{rate.toLocaleString('es-CL')}% del presupuesto</p>
          </Card>
          <Card className="flex flex-col gap-1">
            <h2 className="text-label-lg text-on-surface-variant">Recaudado</h2>
            <p className="font-headline font-semibold text-headline-md text-secondary tabular-nums">{formatClp(totals.income)}</p>
            <p className="text-label-sm font-normal text-on-surface-variant">Rifas, ventas y aportes de actividades</p>
          </Card>
          <Card className="flex flex-col gap-1">
            <h2 className="text-label-lg text-on-surface-variant">Resultado</h2>
            <p className={`font-headline font-semibold text-headline-md tabular-nums ${totals.income - totals.spent < 0 ? 'text-error' : 'text-on-surface'}`}>
              {formatClp(totals.income - totals.spent)}
            </p>
            <p className="text-label-sm font-normal text-on-surface-variant">Recaudado menos gastado</p>
          </Card>
        </section>
      )}

      {data && data.a.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <div role="group" aria-label="Filtrar por estado" className="flex flex-wrap gap-1 p-1 rounded-3xl bg-surface-container-low border border-outline-variant/60 w-fit">
          {tabs.map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={tab === k}
              onClick={() => setTab(k)}
              className={`px-3 py-1.5 rounded-full text-label-sm transition-colors duration-[120ms] ${tab === k ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'}`}
            >
              {label} <span className="tabular-nums opacity-80">({count(k)})</span>
            </button>
          ))}
        </div>
        <ViewToggle value={view} onChange={chooseView} />
        </div>
      )}

      {data?.a.length === 0 && (
        <Card className="flex flex-col items-start gap-gutter-sm">
          <h2 className="font-headline font-semibold text-title-md text-on-surface">Aún no hay actividades</h2>
          <p className="text-body-md text-on-surface-variant">
            Crea una actividad con su presupuesto (paseo, día del alumno, regalo de fin de año). Después registra sus gastos e ingresos desde la misma actividad y quedarán también en el resumen financiero.
          </p>
          {canManage && <button onClick={() => setCreating(true)} className={buttonPrimary}>+ Nueva actividad</button>}
        </Card>
      )}
      {data && data.a.length > 0 && visible.length === 0 && <p className="text-body-md text-on-surface-variant">No hay actividades en este estado.</p>}

      {view === 'cards' ? (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-gutter-md items-start">
          {visible.map((x) => (
            <ActivityCard
              key={x.id}
              x={x}
              canMove={canMove && x.status !== 'CANCELLED'}
              canManage={canManage && x.status === 'PLANNED'}
              canReopen={canManage && x.status !== 'PLANNED'}
              onMove={(kind) => setMoving({ kind, activityId: x.id })}
              onEdit={() => setEditing(x)}
              onStatus={(st) => setStatus(x, st)}
            />
          ))}
        </div>
      ) : (
        visible.length > 0 && <ActivityTable rows={visible} onOpen={(x) => setOpenId(x.id)} />
      )}

      {(() => {
        const x = openId ? data?.a.find((a) => a.id === openId) : undefined;
        if (!x || editing || moving) return null;
        return (
          <Dialog title={x.name} wide onClose={() => setOpenId(null)}>
            <ActivityCard
              bare
              x={x}
              canMove={canMove && x.status !== 'CANCELLED'}
              canManage={canManage && x.status === 'PLANNED'}
              canReopen={canManage && x.status !== 'PLANNED'}
              onMove={(kind) => setMoving({ kind, activityId: x.id })}
              onEdit={() => setEditing(x)}
              onStatus={(st) => setStatus(x, st)}
            />
          </Dialog>
        );
      })()}

      {editing && period && (
        <EditActivity groupId={groupId} year={period.year} activity={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />
      )}
      {moving && period && (
        <MovementDialog
          groupId={groupId}
          periodId={periodId}
          year={period.year}
          balance={balance}
          contributions={[]}
          preset={moving}
          onClose={() => setMoving(null)}
          onSaved={() => { setMoving(null); load(); }}
        />
      )}
      {creating && period && (
        <CreateActivity groupId={groupId} periodId={periodId} year={period.year} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); load(); }} />
      )}
    </AppShell>
  );
}

function ViewToggle({ value, onChange }: { value: ActivitiesView; onChange: (v: ActivitiesView) => void }) {
  const opts: [ActivitiesView, string, React.ReactNode][] = [
    ['cards', 'Tarjetas', <path key="c" d="M3 3h6v6H3zM11 3h6v6h-6zM3 11h6v6H3zM11 11h6v6h-6z" />],
    ['list', 'Lista', <path key="l" d="M3 4h14M3 8h14M3 12h14M3 16h14" />],
  ];
  return (
    <div role="group" aria-label="Vista" className="flex gap-1 p-1 rounded-full bg-surface-container-low border border-outline-variant/60">
      {opts.map(([v, label, icon]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          title={`Ver como ${label.toLowerCase()}`}
          onClick={() => onChange(v)}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-label-sm transition-colors duration-[120ms] ${value === v ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'}`}
        >
          <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">{icon}</svg>
          {label}
        </button>
      ))}
    </div>
  );
}

/** Vista lista: una fila por actividad para comparar muchas de un vistazo. Al tocar una fila se abre su detalle. */
function ActivityTable({ rows, onOpen }: { rows: Activity[]; onOpen: (x: Activity) => void }) {
  const th = 'px-3 py-2 text-left text-label-sm text-on-surface-variant font-medium whitespace-nowrap';
  const num = 'px-3 py-2.5 text-right tabular-nums whitespace-nowrap';
  return (
    <Card className="p-0! overflow-x-auto">
      <table className="stack-table w-full text-body-md">
        <thead className="border-b border-outline-variant/60">
          <tr>
            <th className={th}>Actividad</th>
            <th className={`${th} hidden md:table-cell`}>Fecha</th>
            <th className={th}>Estado</th>
            <th className={`${th} text-right!`}>Presupuesto</th>
            <th className={`${th} text-right!`}>Gastado</th>
            <th className={`${th} text-right! hidden lg:table-cell`}>Recaudado</th>
            <th className={`${th} text-right!`}>Resultado</th>
            <th className={`${th} hidden lg:table-cell w-36`}>Uso</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-outline-variant/40">
          {rows.map((x) => {
            const net = x.income - x.spent;
            const over = x.remaining < 0;
            return (
              <tr
                key={x.id}
                tabIndex={0}
                onClick={() => onOpen(x)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpen(x))}
                className="cursor-pointer hover:bg-surface-container-low focus-visible:bg-surface-container-low outline-none"
                aria-label={`Ver detalle de ${x.name}`}
              >
                <td className="stack-title px-3 py-2.5 max-w-[16rem]">
                  <span className={`block md:truncate text-on-surface ${rowTitle}`}>{x.name}</span>
                  <span className="block md:hidden text-label-sm font-normal text-on-surface-variant">{x.date ? shortDate(x.date) : 'Sin fecha'}</span>
                </td>
                <td className="px-3 py-2.5 hidden md:table-cell text-on-surface-variant whitespace-nowrap">{x.date ? shortDate(x.date) : 'Sin fecha'}</td>
                <td className="stack-end px-3 py-2.5">
                  <span className={`px-2 py-0.5 rounded-full text-label-sm whitespace-nowrap ${statusStyle[x.status]}`}>{ActivityStatusLabel[x.status]}</span>
                </td>
                <td data-label="Presupuesto" className={`${num} text-on-surface`}>{formatClp(x.budget)}</td>
                <td data-label="Gastado" className={`${num} text-error`}>{formatClp(x.spent)}</td>
                <td className={`${num} hidden lg:table-cell text-secondary`}>{formatClp(x.income)}</td>
                <td data-label="Resultado" className={`${num} ${net < 0 ? 'text-error' : 'text-on-surface'}`}>{formatClp(net)}</td>
                <td className="px-3 py-2.5 hidden lg:table-cell">
                  {x.budget === 0 ? (
                    <span className="text-label-sm font-normal text-on-surface-variant">Sin presupuesto</span>
                  ) : (
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-1.5 rounded-full bg-surface-container overflow-hidden">
                        <div className={`h-full rounded-full ${over ? 'bg-error' : 'bg-secondary'}`} style={{ width: `${Math.min(x.executionRate, 100)}%` }} />
                      </div>
                      <span className={`text-label-sm tabular-nums ${over ? 'text-error' : 'font-normal text-on-surface-variant'}`}>{Math.round(x.executionRate)}%</span>
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

function ActivityCard({
  bare = false,
  x,
  canMove,
  canManage,
  canReopen = false,
  onMove,
  onEdit,
  onStatus,
}: {
  bare?: boolean;
  x: Activity;
  canMove: boolean;
  canManage: boolean;
  canReopen?: boolean;
  onMove: (kind: 'INCOME' | 'EXPENSE') => void;
  onEdit: () => void;
  onStatus: (s: ActivityStatus) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const over = x.remaining < 0;
  const net = x.income - x.spent;
  const list = showAll ? x.movements : x.movements.slice(0, 3);
  const Wrap = bare ? 'div' : Card;
  return (
    <Wrap className="flex flex-col gap-gutter-md">
      <header className="flex items-start justify-between gap-gutter-sm">
        <div className="min-w-0">
          {!bare && <h2 className="font-headline font-semibold text-title-md text-on-surface">{x.name}</h2>}
          <p className="text-label-sm font-normal text-on-surface-variant">
            {x.date ? shortDate(x.date) : 'Sin fecha'}
            {x.description ? ` · ${x.description}` : ''}
          </p>
        </div>
        <span className={`px-2.5 py-0.5 rounded-full text-label-sm whitespace-nowrap ${statusStyle[x.status]}`}>{ActivityStatusLabel[x.status]}</span>
      </header>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-md">
        <Stat label="Presupuesto" value={formatClp(x.budget)} />
        <Stat label="Gastado" value={formatClp(x.spent)} tone="text-error" />
        <Stat label="Recaudado" value={formatClp(x.income)} tone="text-secondary" />
        <Stat label="Resultado" value={formatClp(net)} tone={net < 0 ? 'text-error' : 'text-on-surface'} />
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="w-full h-2 rounded-full bg-surface-container overflow-hidden" role="progressbar" aria-label="Gasto sobre presupuesto" aria-valuenow={x.executionRate} aria-valuemin={0} aria-valuemax={100}>
          <div className={`h-full rounded-full ${over ? 'bg-error' : 'bg-secondary'}`} style={{ width: `${Math.min(x.executionRate, 100)}%` }} />
        </div>
        <p className={`text-label-sm tabular-nums ${over ? 'text-error' : 'font-normal text-on-surface-variant'}`}>
          {x.budget === 0
            ? 'Sin presupuesto definido'
            : over
              ? `Sobre presupuesto por ${formatClp(-x.remaining)} (${x.executionRate.toLocaleString('es-CL')}%)`
              : `${x.executionRate.toLocaleString('es-CL')}% del presupuesto usado · quedan ${formatClp(x.remaining)} por gastar`}
        </p>
      </div>

      <div className="flex flex-col">
        <h3 className="text-label-lg text-on-surface mb-1">Movimientos</h3>
        {x.movements.length === 0 ? (
          <p className="text-body-md text-on-surface-variant">Sin movimientos todavía.{canMove ? ' Usa “+ Gasto” o “+ Ingreso”.' : ''}</p>
        ) : (
          <ul className="divide-y divide-outline-variant/40 border-y border-outline-variant/40">
            {list.map((mv) => {
              const voided = mv.status === 'VOIDED';
              return (
                <li key={mv.id} className="py-2 flex items-center justify-between gap-gutter-sm text-body-md">
                  <span className={`min-w-0 truncate ${voided ? 'line-through text-on-surface-variant' : 'text-on-surface'}`}>
                    <span className="text-on-surface-variant tabular-nums mr-2">{shortDate(mv.occurredOn)}</span>
                    {mv.description}
                  </span>
                  <span className={`text-label-lg tabular-nums whitespace-nowrap ${voided ? 'line-through text-on-surface-variant' : mv.type === 'INCOME' ? 'text-secondary' : 'text-error'}`}>
                    {mv.type === 'INCOME' ? '+' : '−'}{formatClp(mv.amount)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {x.movements.length > 3 && (
          <button type="button" onClick={() => setShowAll((v) => !v)} className={`${buttonGhost} self-start mt-1`}>
            {showAll ? 'Ver menos' : `Ver los ${x.movements.length} movimientos`}
          </button>
        )}
      </div>

      {(canMove || canManage || canReopen) && (
        <footer className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-sm border-t border-outline-variant/40">
          <div className="flex flex-wrap gap-gutter-sm">
            {canMove && <button onClick={() => onMove('EXPENSE')} className={buttonSecondary}>+ Gasto</button>}
            {canMove && <button onClick={() => onMove('INCOME')} className={buttonSecondary}>+ Ingreso</button>}
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-1">
              <button onClick={onEdit} className={buttonGhost}>Editar</button>
              <button onClick={() => onStatus('DONE')} className={buttonGhost}>Marcar realizada</button>
              <button onClick={() => onStatus('CANCELLED')} className={`${buttonGhost} text-error!`}>Cancelar</button>
            </div>
          )}
          {canReopen && (
            <button onClick={() => onStatus('PLANNED')} className={`${buttonGhost} ml-auto`} title="Por si se marcó realizada o cancelada por error">
              Volver a planificada
            </button>
          )}
        </footer>
      )}
    </Wrap>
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

function EditActivity({ groupId, year, activity, onClose, onSaved }: { groupId: string; year: number; activity: Activity; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(activity.name);
  const [description, setDescription] = useState(activity.description ?? '');
  const [date, setDate] = useState(activity.date?.slice(0, 10) ?? '');
  const [budget, setBudget] = useState(String(activity.budget));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const b = parseClpInput(budget);
      await api(`/groups/${groupId}/activities/${activity.id}`, {
        method: 'POST',
        body: JSON.stringify({ name, description: description || undefined, date: date || null, budget: Number.isNaN(b) ? 0 : b }),
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Dialog title="Editar actividad" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-gutter-md">
        <Field label="Nombre">
          <input required minLength={2} value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Descripción (opcional)">
          <input value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} />
        </Field>
        <div className="grid grid-cols-2 gap-gutter-md">
          <Field label="Fecha (opcional)">
            <input type="date" min={`${year}-01-01`} max={`${year}-12-31`} value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Presupuesto (CLP)" hint={`Ejecutado hasta ahora: ${formatClp(activity.spent)}`}>
            <input inputMode="numeric" value={budget} onChange={(e) => setBudget(e.target.value)} className={`${inputClass} tabular-nums`} />
          </Field>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-gutter-sm">
          <button type="button" onClick={onClose} className={buttonSecondary}>Cancelar</button>
          <button disabled={busy} className={buttonPrimary}>{busy ? 'Guardando…' : 'Guardar'}</button>
        </div>
      </form>
    </Dialog>
  );
}
