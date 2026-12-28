'use client';

import { useEffect, useState } from 'react';
import { closeConfirmationPhrase, formatClp, matchesCloseConfirmation, overdraftWarning, previewContributionPlan, SurplusDestination, SurplusDestinationLabel } from '@colectia/domain';
import { buttonPrimary, buttonSecondary, Dialog, Field, inputClass, Notice, parseClpInput } from '@/components/ui';
import { api, API_URL } from '@/lib/api';

export interface Category {
  id: string;
  type: 'INCOME' | 'EXPENSE';
  name: string;
}
export interface PayableContribution {
  id: string;
  concept: string;
  pending: number;
  family: { displayName: string };
}

/** Hoy si cae en el año del período; si no, el 1 de marzo de ese año. */
const defaultDate = (year: number) => {
  const t = new Date().toISOString().slice(0, 10);
  return t.startsWith(`${year}-`) ? t : `${year}-03-01`;
};

function useSubmit(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

/** Registrar ingreso, egreso o pago de un aporte. */
export function MovementDialog({
  groupId,
  periodId,
  contributions,
  preset,
  year,
  balance,
  onClose,
  onSaved,
}: {
  groupId: string;
  periodId: string;
  year: number;
  balance: number;
  contributions: PayableContribution[];
  /** Pago de un aporte, o ingreso/egreso ya asociado a una actividad. */
  preset?: { contributionId: string } | { kind: 'INCOME' | 'EXPENSE'; activityId: string };
  onClose: () => void;
  onSaved: () => void;
}) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [activities, setActivities] = useState<{ id: string; name: string; status: string }[]>([]);
  const [activityId, setActivityId] = useState(preset && 'activityId' in preset ? preset.activityId : '');
  const [kind, setKind] = useState<'PAYMENT' | 'INCOME' | 'EXPENSE'>(preset && 'kind' in preset ? preset.kind : 'PAYMENT');
  const presetContribution = preset && 'contributionId' in preset ? preset.contributionId : undefined;
  const [contributionId, setContributionId] = useState(presetContribution ?? '');
  const [categoryId, setCategoryId] = useState('');
  const presetPending = contributions.find((c) => c.id === presetContribution)?.pending;
  const [amount, setAmount] = useState(presetPending ? String(presetPending) : '');
  const [occurredOn, setOccurredOn] = useState(defaultDate(year));
  const [description, setDescription] = useState(presetContribution ? 'Transferencia' : '');
  const { busy, error, run } = useSubmit(onSaved);

  useEffect(() => {
    api<Category[]>(`/groups/${groupId}/categories`).then(setCategories).catch(() => setCategories([]));
    api<{ id: string; name: string; status: string }[]>(`/groups/${groupId}/periods/${periodId}/activities`)
      .then((a) => setActivities(a.filter((x) => x.status !== 'CANCELLED')))
      .catch(() => setActivities([]));
  }, [groupId, periodId]);

  const payable = contributions.filter((c) => c.pending > 0);
  const selected = contributions.find((c) => c.id === contributionId);
  const type = kind === 'EXPENSE' ? 'EXPENSE' : 'INCOME';

  function submit(e: React.FormEvent) {
    e.preventDefault();
    run(() =>
      api(`/groups/${groupId}/movements`, {
        method: 'POST',
        body: JSON.stringify({
          periodId,
          type,
          amount: parseClpInput(amount),
          occurredOn,
          description,
          ...(kind === 'PAYMENT' ? { contributionId } : { categoryId }),
          ...(kind !== 'PAYMENT' && activityId ? { activityId } : {}),
        }),
      }),
    );
  }

  const tabs: [typeof kind, string][] = [
    ['PAYMENT', 'Pago de aporte'],
    ['INCOME', 'Otro ingreso'],
    ['EXPENSE', 'Egreso'],
  ];

  return (
    <Dialog title="Registrar movimiento" onClose={onClose}>
      <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-surface-container-low border border-outline-variant/60">
        {tabs.map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              setKind(k);
              setCategoryId('');
            }}
            className={`py-2 rounded-full text-label-sm transition-colors duration-[120ms] ${kind === k ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="flex flex-col gap-gutter-md">
        {kind === 'PAYMENT' ? (
          <Field label="Aporte" hint={selected ? `Pendiente: ${formatClp(selected.pending)}` : undefined}>
            <select
              required
              value={contributionId}
              onChange={(e) => {
                setContributionId(e.target.value);
                const c = contributions.find((x) => x.id === e.target.value);
                if (c) setAmount(String(c.pending));
              }}
              className={inputClass}
            >
              <option value="">Selecciona familia y cuota</option>
              {payable.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.family.displayName} · {c.concept} · {formatClp(c.pending)}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <Field label="Categoría">
            <select required value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={inputClass}>
              <option value="">Selecciona una categoría</option>
              {categories
                .filter((c) => c.type === type)
                .map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
            </select>
          </Field>
        )}
        {kind !== 'PAYMENT' && activities.length > 0 && (
          <Field label="Actividad (opcional)">
            <select value={activityId} onChange={(e) => setActivityId(e.target.value)} className={inputClass}>
              <option value="">Sin actividad</option>
              {activities.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </Field>
        )}
        <div className="grid grid-cols-2 gap-gutter-md">
          <Field label="Monto (CLP)">
            <input required inputMode="numeric" placeholder="8.500" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inputClass} tabular-nums`} />
          </Field>
          <Field label="Fecha">
            <input required type="date" min={`${year}-01-01`} max={`${year}-12-31`} value={occurredOn} onChange={(e) => setOccurredOn(e.target.value)} className={inputClass} />
          </Field>
        </div>
        {kind === 'EXPENSE' && overdraftWarning(balance, parseClpInput(amount) || 0) && (
          <div className="rounded-md bg-warning-container text-on-warning-container p-3 text-body-md">
            Este egreso deja el saldo en {formatClp(balance - (parseClpInput(amount) || 0))}. Puedes registrarlo igual.
          </div>
        )}
        <Field label="Descripción">
          <input required minLength={3} placeholder={kind === 'EXPENSE' ? 'Cartulinas y plumones' : 'Transferencia'} value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} />
        </Field>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-gutter-sm">
          <button type="button" onClick={onClose} className={buttonSecondary}>Cancelar</button>
          <button disabled={busy} className={buttonPrimary}>{busy ? 'Guardando…' : 'Registrar'}</button>
        </div>
      </form>
    </Dialog>
  );
}

/** Anular un movimiento confirmado. No se borra: queda tachado con su motivo. */
export function VoidDialog({
  groupId,
  movement,
  onClose,
  onSaved,
}: {
  groupId: string;
  movement: { id: string; description: string; amount: number };
  onClose: () => void;
  onSaved: () => void;
}) {
  const [reason, setReason] = useState('');
  const { busy, error, run } = useSubmit(onSaved);
  return (
    <Dialog title="Anular movimiento" onClose={onClose}>
      <Notice>
        «{movement.description}» por {formatClp(movement.amount)} quedará visible como anulado, con el motivo que indiques. Esta acción no se puede deshacer.
      </Notice>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(() => api(`/groups/${groupId}/movements/${movement.id}/void`, { method: 'POST', body: JSON.stringify({ reason }) }));
        }}
        className="flex flex-col gap-gutter-md"
      >
        <Field label="Motivo">
          <input required minLength={5} placeholder="Pago registrado dos veces" value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass} />
        </Field>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-gutter-sm">
          <button type="button" onClick={onClose} className={buttonSecondary}>Cancelar</button>
          <button disabled={busy} className={`${buttonPrimary} bg-error!`}>{busy ? 'Anulando…' : 'Anular'}</button>
        </div>
      </form>
    </Dialog>
  );
}

const MONTHS = ['Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const lastDay = (year: number, monthIndex0: number) => new Date(Date.UTC(year, monthIndex0 + 1, 0)).toISOString().slice(0, 10);

/** Crear un plan de cuotas: genera un aporte por familia y vencimiento. */
export function PlanDialog({
  groupId,
  periodId,
  year,
  onClose,
  onSaved,
}: {
  groupId: string;
  periodId: string;
  year: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [concept, setConcept] = useState('Cuota mensual');
  const [kind, setKind] = useState<'MONTHLY' | 'ANNUAL' | 'EXTRAORDINARY' | 'VOLUNTARY'>('MONTHLY');
  const [amount, setAmount] = useState('');
  const [months, setMonths] = useState<number[]>(MONTHS.map((_, i) => i));
  const [dueDate, setDueDate] = useState(`${year}-03-31`);
  const [families, setFamilies] = useState<number | null>(null);
  const [review, setReview] = useState(false);
  const { busy, error, run } = useSubmit(onSaved);

  useEffect(() => {
    api<{ id: string }[]>(`/groups/${groupId}/families`).then((f) => setFamilies(f.length)).catch(() => setFamilies(null));
  }, [groupId]);

  const dueDates = kind === 'MONTHLY' ? [...months].sort((a, b) => a - b).map((i) => lastDay(year, i + 2)) : [dueDate];
  const amountClp = parseClpInput(amount);
  const preview = previewContributionPlan({ amount: Number.isFinite(amountClp) ? amountClp : 0, dueDates: dueDates.length, families: families ?? 0 });
  const shortDue = (d: string) => new Date(d).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', timeZone: 'UTC' }).replace('.', '');

  // Paso 2: resumen antes de crear. Evita errores como cargar 4 cuotas cuando era 1.
  if (review) {
    return (
      <Dialog title="Revisa el cobro antes de crearlo" onClose={onClose}>
        <dl className="rounded-md bg-surface-container-low p-3 grid grid-cols-[auto_1fr] gap-x-gutter-md gap-y-1 text-body-md">
          <dt className="text-on-surface-variant">Concepto</dt>
          <dd className="text-on-surface">{concept}</dd>
          <dt className="text-on-surface-variant">Monto por cuota</dt>
          <dd className="text-on-surface tabular-nums">{formatClp(amountClp)}</dd>
          <dt className="text-on-surface-variant">Cuotas por familia</dt>
          <dd className="text-on-surface tabular-nums">
            {dueDates.length} ({dueDates.map(shortDue).join(', ')})
          </dd>
          <dt className="text-on-surface-variant">Familias activas</dt>
          <dd className="text-on-surface tabular-nums">{families ?? '—'}</dd>
        </dl>
        <div className="rounded-md border border-outline-variant p-3 flex flex-col gap-1">
          <p className="text-body-md text-on-surface tabular-nums">
            Cada familia deberá {formatClp(preview.perFamily)}
            {dueDates.length > 1 ? ` en ${dueDates.length} cuotas de ${formatClp(amountClp)}` : ''}.
          </p>
          <p className="text-body-md text-on-surface-variant tabular-nums">
            Se crearán {preview.contributions.toLocaleString('es-CL')} cuotas, por un total de {formatClp(preview.total)}.
          </p>
        </div>
        {dueDates.length > 1 && (
          <Notice>Si era un solo pago, vuelve y elige otro tipo o marca un solo mes.</Notice>
        )}
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-gutter-sm">
          <button type="button" onClick={() => setReview(false)} className={buttonSecondary}>Volver y corregir</button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              run(() =>
                api(`/groups/${groupId}/contribution-plans`, {
                  method: 'POST',
                  body: JSON.stringify({ periodId, concept, kind, amount: amountClp, dueDates }),
                }),
              )
            }
            className={buttonPrimary}
          >
            {busy ? 'Creando…' : `Crear ${preview.contributions.toLocaleString('es-CL')} cuotas`}
          </button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title="Nueva cuota o aporte" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setReview(true);
        }}
        className="flex flex-col gap-gutter-md"
      >
        <Field label="Tipo">
          <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className={inputClass}>
            <option value="MONTHLY">Cuota mensual</option>
            <option value="ANNUAL">Cuota anual</option>
            <option value="EXTRAORDINARY">Aporte extraordinario</option>
            <option value="VOLUNTARY">Aporte voluntario</option>
          </select>
        </Field>
        <Field label="Concepto">
          <input required minLength={2} value={concept} onChange={(e) => setConcept(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Monto por familia (CLP)" hint={kind === 'MONTHLY' ? 'Monto de cada cuota mensual, no del total del año.' : undefined}>
          <input required inputMode="numeric" placeholder="8.500" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inputClass} tabular-nums`} />
        </Field>
        {kind === 'MONTHLY' ? (
          <Field label="Meses" hint="Vence el último día de cada mes marcado.">
            <div className="flex flex-wrap gap-gutter-sm">
              {MONTHS.map((m, i) => {
                const on = months.includes(i);
                return (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setMonths(on ? months.filter((x) => x !== i) : [...months, i])}
                    className={`px-3 py-1 rounded-full text-label-sm border ${on ? 'bg-primary-container text-on-primary-container border-primary/30' : 'text-on-surface-variant border-outline-variant'}`}
                  >
                    {m}
                  </button>
                );
              })}
            </div>
          </Field>
        ) : (
          <Field label="Vencimiento">
            <input required type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputClass} />
          </Field>
        )}
        <Notice>
          Se creará {dueDates.length === 1 ? 'un aporte' : `${dueDates.length} aportes`} por cada familia activa del curso. Son compromisos: no suman al saldo hasta que se registra el pago.
        </Notice>
        <div className="flex justify-end gap-gutter-sm">
          <button type="button" onClick={onClose} className={buttonSecondary}>Cancelar</button>
          <button disabled={dueDates.length === 0} className={buttonPrimary}>Revisar</button>
        </div>
      </form>
    </Dialog>
  );
}

/** Descargar rendición en PDF o Excel para un rango de fechas del período. */
/** Rango de fechas y descarga de la rendición (PDF o Excel). */
export function ReportForm({ groupId, periodId, year }: { groupId: string; periodId: string; year: number }) {
  const [from, setFrom] = useState(`${year}-01-01`);
  const [to, setTo] = useState(`${year}-12-31`);
  const href = (fmt: 'pdf' | 'xlsx') =>
    `${API_URL}/groups/${groupId}/periods/${periodId}/report.${fmt}?from=${from}&to=${to}`;
  const valid = from <= to;
  return (
    <div className="flex flex-col gap-gutter-md">
      <p className="text-body-md text-on-surface-variant">
        Incluye saldo inicial, ingresos, egresos, saldo final, resumen por categoría, detalle de movimientos con sus respaldos y los anulados.
      </p>
      <div className="grid grid-cols-2 gap-gutter-md md:max-w-md">
        <Field label="Desde">
          <input type="date" min={`${year}-01-01`} max={`${year}-12-31`} value={from} onChange={(e) => setFrom(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Hasta">
          <input type="date" min={`${year}-01-01`} max={`${year}-12-31`} value={to} onChange={(e) => setTo(e.target.value)} className={inputClass} />
        </Field>
      </div>
      {!valid && <Notice tone="error">La fecha inicial debe ser anterior a la final.</Notice>}
      <div className="flex flex-wrap gap-gutter-sm">
        <a aria-disabled={!valid} href={valid ? href('pdf') : undefined} target="_blank" rel="noreferrer" className={buttonPrimary}>Ver PDF</a>
        <a aria-disabled={!valid} href={valid ? href('xlsx') : undefined} className={buttonSecondary}>Descargar Excel</a>
      </div>
    </div>
  );
}

export function CloseDialog({
  groupId,
  periodId,
  year,
  balance,
  onClose,
  onSaved,
}: {
  groupId: string;
  periodId: string;
  year: number;
  balance: number;
  onClose: () => void;
  onSaved: (nextPeriodId?: string) => void;
}) {
  const dests = Object.values(SurplusDestination);
  const [amounts, setAmounts] = useState<Record<string, string>>({ CARRY_OVER: balance > 0 ? String(balance) : '' });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [generalNote, setGeneralNote] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const phrase = closeConfirmationPhrase(year);
  const confirmed = matchesCloseConfirmation(typed, year);

  const allocations = dests
    .map((d) => ({ destination: d, amount: parseClpInput(amounts[d] ?? ''), note: notes[d] || undefined }))
    .filter((a) => a.amount > 0);
  const total = allocations.reduce((t, a) => t + a.amount, 0);
  const surplus = Math.max(balance, 0);
  const matches = total === surplus;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ nextPeriodId?: string }>(`/groups/${groupId}/periods/${periodId}/close`, {
        method: 'POST',
        body: JSON.stringify({ allocations, notes: generalNote || undefined, confirmation: typed }),
      });
      onSaved(res.nextPeriodId);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Cerrar período ${year}`} onClose={onClose}>
      <div className="rounded-md bg-surface-container-low p-3 flex items-center justify-between">
        <span className="text-label-lg text-on-surface-variant">Saldo final</span>
        <span className={`font-headline font-semibold text-headline-md tabular-nums ${balance < 0 ? 'text-error' : 'text-on-surface'}`}>{formatClp(balance)}</span>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-gutter-md">
        {surplus > 0 ? (
          <>
            <p className="text-body-md text-on-surface-variant">Define el destino del excedente. Puedes combinar destinos; deben sumar exactamente el saldo final.</p>
            {dests.map((d) => (
              <div key={d} className="grid grid-cols-12 gap-gutter-sm items-end">
                <div className="col-span-5"><Field label={SurplusDestinationLabel[d]}><input inputMode="numeric" placeholder="0" value={amounts[d] ?? ''} onChange={(e) => setAmounts({ ...amounts, [d]: e.target.value })} className={`${inputClass} tabular-nums`} /></Field></div>
                <div className="col-span-7"><Field label="Detalle (opcional)"><input placeholder={d === 'REFUND_FAMILIES' ? '$1.000 por familia' : ''} value={notes[d] ?? ''} onChange={(e) => setNotes({ ...notes, [d]: e.target.value })} className={inputClass} /></Field></div>
              </div>
            ))}
            <p className={`text-label-lg tabular-nums ${matches ? 'text-secondary' : 'text-warning'}`}>
              Asignado {formatClp(total)} de {formatClp(surplus)}{matches ? '' : ` · faltan ${formatClp(surplus - total)}`}
            </p>
          </>
        ) : (
          <Notice>No hay excedente que distribuir. {balance < 0 ? 'El déficit quedará registrado en la rendición final.' : ''}</Notice>
        )}
        <Field label="Observaciones (opcional)">
          <input placeholder="Acordado en reunión de apoderados del 2 de diciembre" value={generalNote} onChange={(e) => setGeneralNote(e.target.value)} className={inputClass} />
        </Field>
        <div className="rounded-md border border-error/40 bg-error-container/30 p-3 flex flex-col gap-gutter-sm">
          <p className="text-body-md text-on-surface">
            Esta acción no se puede deshacer. El período quedará en modo lectura: se podrá consultar y descargar su rendición, pero no registrar, anular ni corregir nada. Si alguien eliminó su cuenta o se eliminaron los datos de una familia, los comprobantes de sus pagos se borran al cerrar.
          </p>
          <Field label={`Para confirmar, escribe «${phrase}»`}>
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              aria-describedby="close-phrase"
              className={inputClass}
            />
          </Field>
          <span id="close-phrase" className="sr-only">Frase requerida: {phrase}</span>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-gutter-sm">
          <button type="button" onClick={onClose} className={buttonSecondary}>Cancelar</button>
          <button disabled={busy || !confirmed || !matches} className={`${buttonPrimary} bg-error! disabled:opacity-50`}>{busy ? 'Cerrando…' : `Cerrar período ${year}`}</button>
        </div>
      </form>
    </Dialog>
  );
}
