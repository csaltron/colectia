'use client';

import { useEffect, useState } from 'react';
import { ContributionStatusLabel, formatClp, type ContributionStatus } from '@colectia/domain';
import { buttonGhost, buttonPrimary, buttonSecondary, Dialog, Field, inputClass, Notice, parseClpInput } from '@/components/ui';
import { api } from '@/lib/api';

export interface CorrectableContribution {
  id: string;
  concept: string;
  expectedAmount: number;
  pending: number;
  dueDate: string;
  status: ContributionStatus;
  family: { displayName: string };
}

type Action = 'edit' | 'exempt' | 'unexempt' | 'void';

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace('.', '');

/**
 * Corregir una cuota: editar monto o vencimiento, eximirla o anularla. La API rechaza
 * cualquier corrección si la cuota tiene pagos registrados o en revisión.
 */
export function ContributionDialog({
  groupId,
  year,
  contribution: c,
  informed,
  onClose,
  onSaved,
}: {
  groupId: string;
  year: number;
  contribution: CorrectableContribution;
  informed: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const hasMoney = c.pending < c.expectedAmount && c.status !== 'EXEMPT';
  const actions: [Action, string][] = c.status === 'EXEMPT'
    ? [['unexempt', 'Quitar exención'], ['void', 'Anular cuota']]
    : [['edit', 'Editar monto o vencimiento'], ['exempt', 'Eximir'], ['void', 'Anular cuota']];
  const [action, setAction] = useState<Action>(actions[0][0]);
  const [amount, setAmount] = useState(String(c.expectedAmount));
  const [dueDate, setDueDate] = useState(c.dueDate.slice(0, 10));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blocked = (hasMoney || informed) && action !== 'unexempt';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const base = `/groups/${groupId}/contributions/${c.id}`;
      if (action === 'void') await api(`${base}/void`, { method: 'POST', body: JSON.stringify({ reason }) });
      if (action === 'exempt') await api(`${base}/exempt`, { method: 'POST', body: JSON.stringify({ exempt: true, reason }) });
      if (action === 'unexempt') await api(`${base}/exempt`, { method: 'POST', body: JSON.stringify({ exempt: false }) });
      if (action === 'edit') {
        const next = parseClpInput(amount);
        const body = {
          ...(next !== c.expectedAmount ? { expectedAmount: next } : {}),
          ...(dueDate !== c.dueDate.slice(0, 10) ? { dueDate } : {}),
          reason,
        };
        if (!('expectedAmount' in body) && !('dueDate' in body)) throw new Error('No cambiaste el monto ni el vencimiento.');
        await api(base, { method: 'POST', body: JSON.stringify(body) });
      }
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="Corregir cuota" onClose={onClose}>
      <div className="rounded-md bg-surface-container-low p-3 text-body-md">
        <p className="text-on-surface">{c.family.displayName} · {c.concept}</p>
        <p className="text-on-surface-variant tabular-nums">
          {formatClp(c.expectedAmount)} · vence {shortDate(c.dueDate)} · {ContributionStatusLabel[c.status]}
        </p>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-gutter-md">
        <div role="radiogroup" aria-label="Qué quieres hacer" className="flex flex-col gap-1">
          {actions.map(([k, label]) => (
            <label key={k} className="flex items-center gap-gutter-sm text-body-md text-on-surface">
              <input type="radio" name="action" checked={action === k} onChange={() => setAction(k)} className="accent-primary" />
              {label}
            </label>
          ))}
        </div>
        {blocked ? (
          <Notice tone="error">
            {informed
              ? 'Esta cuota tiene un pago informado en revisión. Apruébalo o recházalo antes de corregirla.'
              : 'Esta cuota tiene pagos registrados. Para corregirla, anula primero el pago en Ingresos y egresos.'}
          </Notice>
        ) : (
          <>
            {action === 'edit' && (
              <div className="grid grid-cols-2 gap-gutter-md">
                <Field label="Monto (CLP)">
                  <input required inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inputClass} tabular-nums`} />
                </Field>
                <Field label="Vencimiento">
                  <input required type="date" min={`${year}-01-01`} max={`${year}-12-31`} value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputClass} />
                </Field>
              </div>
            )}
            {action === 'void' && (
              <Notice>La cuota quedará visible como anulada, con el motivo que indiques, y dejará de contar como deuda. No se puede deshacer.</Notice>
            )}
            {action === 'exempt' && <Notice>La familia no deberá pagar esta cuota. Puedes quitar la exención después.</Notice>}
            {action !== 'unexempt' && (
              <Field label="Motivo" hint="Queda en la bitácora del curso.">
                <input
                  required
                  minLength={5}
                  placeholder={action === 'exempt' ? 'Beca acordada por la directiva' : action === 'void' ? 'Cobro cargado dos veces' : 'Monto acordado en reunión'}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className={inputClass}
                />
              </Field>
            )}
          </>
        )}
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-gutter-sm">
          <button type="button" onClick={onClose} className={buttonSecondary}>Cancelar</button>
          <button disabled={busy || blocked} className={`${buttonPrimary} ${action === 'void' ? 'bg-error!' : ''}`}>
            {busy ? 'Guardando…' : action === 'void' ? 'Anular cuota' : 'Guardar'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

interface Plan {
  id: string;
  concept: string;
  amount: number;
  createdAt: string;
  active: number;
  voided: number;
  families: number;
  dueDates: number;
  withMoney: number;
}

interface MissingFamilies {
  installments: { concept: string; dueDate: string; amount: number }[];
  families: { id: string; displayName: string; missingDueDates: string[] }[];
}

const chip = (on: boolean) =>
  `px-3 py-1 rounded-full text-label-sm border ${on ? 'bg-primary-container text-on-primary-container border-primary/30' : 'text-on-surface-variant border-outline-variant'}`;

/**
 * Sumar a un cobro ya creado las familias que no lo tienen (p. ej. una familia que llegó
 * después). Por defecto solo se marcan las cuotas que aún no vencen: cobrar las vencidas
 * a quien llegó tarde es una decisión explícita del tesorero.
 */
function AddFamiliesView({ groupId, plan, onBack, onSaved }: { groupId: string; plan: Plan; onBack: () => void; onSaved: () => void }) {
  const [data, setData] = useState<MissingFamilies | null>(null);
  const [families, setFamilies] = useState<string[]>([]);
  const [dueDates, setDueDates] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = new Date().toLocaleDateString('sv-SE', {
    timeZone: 'America/Santiago',
  });

  useEffect(() => {
    api<MissingFamilies>(`/groups/${groupId}/contribution-plans/${plan.id}/missing-families`)
      .then((d) => {
        setData(d);
        setDueDates(d.installments.filter((i) => i.dueDate >= today).map((i) => i.dueDate));
        if (d.families.length === 1) setFamilies([d.families[0].id]);
      })
      .catch((e: Error) => setError(e.message));
  }, [groupId, plan.id, today]);

  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const rows = (data?.families ?? [])
    .filter((f) => families.includes(f.id))
    .flatMap((f) => (data?.installments ?? []).filter((i) => dueDates.includes(i.dueDate) && f.missingDueDates.includes(i.dueDate)));
  const total = rows.reduce((sum, i) => sum + i.amount, 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/groups/${groupId}/contribution-plans/${plan.id}/families`, {
        method: 'POST',
        body: JSON.stringify({ familyIds: families, dueDates }),
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Agregar familias a «${plan.concept}»`} onClose={onBack}>
      {!data && !error && <p className="text-body-md text-on-surface-variant">Cargando…</p>}
      {data && data.families.length === 0 && <p className="text-body-md text-on-surface-variant">Todas las familias activas ya tienen las cuotas de este cobro.</p>}
      {data && data.families.length > 0 && (
        <form onSubmit={submit} className="flex flex-col gap-gutter-md">
          <Field label="Familias" hint="Solo aparecen las familias activas a las que les falta alguna cuota de este cobro.">
            <div className="flex flex-wrap gap-2">
              {data.families.map((f) => (
                <button key={f.id} type="button" aria-pressed={families.includes(f.id)} onClick={() => setFamilies(toggle(families, f.id))} className={chip(families.includes(f.id))}>
                  {f.displayName}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Cuotas a asignar" hint="Las vencidas quedan sin marcar: márcalas solo si la familia también debe pagarlas.">
            <div className="flex flex-wrap gap-2">
              {data.installments.map((i) => {
                const overdue = i.dueDate < today;
                return (
                  <button
                    key={i.dueDate}
                    type="button"
                    aria-pressed={dueDates.includes(i.dueDate)}
                    onClick={() => setDueDates(toggle(dueDates, i.dueDate))}
                    className={chip(dueDates.includes(i.dueDate))}
                  >
                    {shortDate(i.dueDate)}
                    {overdue ? ' · vencida' : ''}
                  </button>
                );
              })}
            </div>
          </Field>
          <Notice>
            {rows.length > 0
              ? `Se ${rows.length === 1 ? 'creará' : 'crearán'} ${rows.length} cuota${rows.length === 1 ? '' : 's'} por un total de ${formatClp(total)}. Las cuotas que la familia ya tiene no se duplican.`
              : 'Elige al menos una familia y una cuota.'}
          </Notice>
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex justify-end gap-gutter-sm">
            <button type="button" onClick={onBack} className={buttonSecondary}>
              Volver
            </button>
            <button disabled={busy || rows.length === 0} className={buttonPrimary}>
              {busy ? 'Agregando…' : `Crear ${rows.length} cuota${rows.length === 1 ? '' : 's'}`}
            </button>
          </div>
        </form>
      )}
      {error && !data && <Notice tone="error">{error}</Notice>}
    </Dialog>
  );
}

/** Cobros creados en el período: sumar familias que llegaron después o anular uno completo. */
export function PlansDialog({ groupId, periodId, onClose, onSaved }: { groupId: string; periodId: string; onClose: () => void; onSaved: () => void }) {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [target, setTarget] = useState<Plan | null>(null);
  const [adding, setAdding] = useState<Plan | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Plan[]>(`/groups/${groupId}/periods/${periodId}/contribution-plans`).then(setPlans).catch((e: Error) => setError(e.message));
  }, [groupId, periodId]);

  async function voidPlan(e: React.FormEvent) {
    e.preventDefault();
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/groups/${groupId}/contribution-plans/${target.id}/void`, { method: 'POST', body: JSON.stringify({ reason }) });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (adding) return <AddFamiliesView groupId={groupId} plan={adding} onBack={() => setAdding(null)} onSaved={onSaved} />;

  if (target) {
    return (
      <Dialog title="Anular cobro completo" onClose={onClose}>
        <Notice>
          Se anularán las {target.active} cuotas de «{target.concept}» ({target.families} familias × {target.dueDates} vencimiento{target.dueDates === 1 ? '' : 's'}, {formatClp(target.amount)} cada una). Quedan visibles como anuladas, con el motivo. No se puede deshacer.
        </Notice>
        <form onSubmit={voidPlan} className="flex flex-col gap-gutter-md">
          <Field label="Motivo" hint="Queda en la bitácora del curso.">
            <input required minLength={5} placeholder="Cobro cargado con 4 cuotas en vez de 1" value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass} />
          </Field>
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex justify-end gap-gutter-sm">
            <button type="button" onClick={() => { setTarget(null); setError(null); }} className={buttonSecondary}>Volver</button>
            <button disabled={busy} className={`${buttonPrimary} bg-error!`}>{busy ? 'Anulando…' : `Anular ${target.active} cuotas`}</button>
          </div>
        </form>
      </Dialog>
    );
  }

  return (
    <Dialog title="Cobros del período" onClose={onClose}>
      <p className="text-body-md text-on-surface-variant">
        Si llegó una familia nueva, súmala a los cobros que le correspondan. Si un cobro se cargó mal, anúlalo completo y vuelve a crearlo. Para corregir una sola cuota, ábrela desde la familia.
      </p>
      {error && <Notice tone="error">{error}</Notice>}
      {!plans && !error && <p className="text-body-md text-on-surface-variant">Cargando…</p>}
      {plans && plans.length === 0 && <p className="text-body-md text-on-surface-variant">Aún no hay cobros en este período.</p>}
      {plans && plans.length > 0 && (
        <ul className="flex flex-col divide-y divide-outline-variant/40">
          {plans.map((p) => (
            <li key={p.id} className="py-gutter-sm flex items-start justify-between gap-gutter-sm">
              <div className="text-body-md">
                <p className="text-label-lg text-on-surface">{p.concept}</p>
                <p className="text-label-sm text-on-surface-variant tabular-nums">
                  {p.active > 0
                    ? `${p.active} cuotas · ${p.families} familias × ${p.dueDates} vencimiento${p.dueDates === 1 ? '' : 's'} · ${formatClp(p.amount)} c/u`
                    : 'Anulado'}
                  {p.voided > 0 && p.active > 0 ? ` · ${p.voided} anuladas` : ''}
                  {p.withMoney > 0 ? ` · ${p.withMoney} con pagos` : ''}
                </p>
              </div>
              {p.active > 0 && (
                <div className="flex flex-col items-end shrink-0">
                  <button type="button" onClick={() => setAdding(p)} className={`${buttonGhost} whitespace-nowrap`}>
                    Agregar familias
                  </button>
                  <button
                    type="button"
                    onClick={() => setTarget(p)}
                    disabled={p.withMoney > 0}
                    title={p.withMoney > 0 ? 'Tiene cuotas con pagos: anula primero esos pagos o corrige las cuotas una por una' : undefined}
                    className={`${buttonGhost} text-error! whitespace-nowrap disabled:opacity-50`}
                  >
                    Anular cobro
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
