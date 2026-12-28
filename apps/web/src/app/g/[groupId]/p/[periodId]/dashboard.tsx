'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  can,
  formatClp,
  Permission,
  selectDueForReminder,
  SurplusDestinationLabel,
  todayInChile,
  whatsappReminderText,
  whatsappUrl,
  type ContributionStatus,
  type Role,
  type SurplusDestination,
} from '@colectia/domain';
import { AppShell, type ShellContext } from '@/components/app-shell';
import { buttonGhost, Card, inputClass, Notice, StatusChip } from '@/components/ui';
import { api, API_URL, uploadFile } from '@/lib/api';
import { MovementDialog, PlanDialog, VoidDialog } from './forms';
import { ContributionDialog, PlansDialog } from './corrections';
import { PaymentReportsCard, RemindersDialog, ReportPaymentDialog, type PaymentReport } from './cobranza';
import { groupLinks } from '@/components/nav';
import { RegisterMenu } from '@/components/register-menu';

interface Summary {
  period: { year: number; status: string };
  openingBalance: number;
  totalIncome: number;
  totalExpense: number;
  balance: number;
  collection: { expected: number; collected: number; pending: number; collectionRate: number };
}
interface Contribution {
  id: string;
  familyId: string;
  concept: string;
  expectedAmount: number;
  pending: number;
  dueDate: string;
  status: ContributionStatus;
  voidReason: string | null;
  exemptReason: string | null;
  family: { displayName: string };
}
interface Movement {
  id: string;
  type: 'INCOME' | 'EXPENSE';
  amount: number;
  occurredOn: string;
  description: string;
  status: 'CONFIRMED' | 'VOIDED';
  voidReason: string | null;
  category: { name: string } | null;
  activity: { id: string; name: string } | null;
  /** Familia del pago (solo visible para la directiva, o para el apoderado si es la suya). */
  family: { id: string; displayName: string } | null;
  receipts: { id: string; fileName: string; purgedAt: string | null }[];
  paymentReport: { id: string; purgedAt: string | null } | null;
}
interface GroupItem {
  id: string;
  name: string;
  school: string;
  roles: Role[];
}

type DialogState =
  | { kind: 'movement'; contributionId?: string }
  | { kind: 'void'; movement: Movement }
  | { kind: 'plan' }
  | { kind: 'plans' }
  | { kind: 'correct'; contribution: Contribution }
  | { kind: 'reminders' }
  | { kind: 'inform'; contribution: Contribution }
  | null;

interface Closure {
  finalBalance?: number;
  notes?: string | null;
  createdAt?: string;
  allocations?: { id: string; destination: SurplusDestination; amount: number; note: string | null }[];
}

/** Fecha corta según el sistema de diseño: "14 may 2026". */
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace('.', '');

const th = 'px-gutter-md py-2.5 text-label-sm text-on-surface-variant text-left';
const td = 'px-gutter-md py-2.5 text-body-md';

function Kpi({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Card className="h-full flex flex-col justify-between gap-gutter-sm">
      <h2 className="text-label-lg text-on-surface-variant">{label}</h2>
      {children}
    </Card>
  );
}

export function Dashboard({ groupId, periodId }: { groupId: string; periodId: string }) {
  const [data, setData] = useState<{ s: Summary; c: Contribution[]; m: Movement[]; g?: GroupItem; closure: Closure; r: PaymentReport[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const searchParams = useSearchParams();
  // Desde Miembros (familia recién creada) se llega con ?cobros=1 para abrir la lista de cobros.
  const [dialog, setDialog] = useState<DialogState>(() => (searchParams.has('cobros') ? { kind: 'plans' } : null));

  const load = useCallback(() => {
    const base = `/groups/${groupId}/periods/${periodId}`;
    Promise.all([
      api<Summary>(`${base}/summary`),
      api<Contribution[]>(`${base}/contributions`),
      api<Movement[]>(`${base}/movements`),
      api<GroupItem[]>('/me/groups'),
      api<Closure>(`${base}/closure`),
      api<PaymentReport[]>(`${base}/payment-reports`).catch(() => [] as PaymentReport[]),
    ])
      .then(([s, c, m, gs, closure, r]) => setData({ s, c, m, g: gs.find((x) => x.id === groupId), closure, r }))
      .catch((e: Error) => setError(e.message));
  }, [groupId, periodId]);

  useEffect(load, [load]);

  // Al abrir con ?cobros=1 se limpia la URL para que recargar no vuelva a abrir la ventana.
  useEffect(() => {
    if (!searchParams.has('cobros')) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('cobros');
    window.history.replaceState(null, '', url.pathname + url.search);
  }, [searchParams]);

  const saved = () => {
    setDialog(null);
    load();
  };
  const roles = data?.g?.roles ?? [];
  const open = data?.s.period.status !== 'CLOSED';
  const canWrite = open && can(roles, Permission.MOVEMENTS_WRITE);
  const canPlan = open && can(roles, Permission.CONTRIBUTIONS_MANAGE);
  const canInform = open && can(roles, Permission.PAYMENTS_REPORT);

  const context: ShellContext | undefined = data
    ? {
        groupId,
        periodId,
        groupName: data.g?.name,
        schoolName: data.g?.school,
        year: data.s.period.year,
        links: groupLinks(groupId, periodId, data.g?.roles ?? [], 'resumen'),
      }
    : undefined;

  return (
    <AppShell
      title="Resumen financiero"
      context={context}
      actions={
        <RegisterMenu
          options={[
            ...(canWrite ? [{ title: 'Nuevo movimiento', hint: 'Pago de una familia, ingreso o gasto', onSelect: () => setDialog({ kind: 'movement' }) }] : []),
            ...(canPlan ? [{ title: 'Nueva cuota', hint: 'Cobro a todas las familias o a algunas', onSelect: () => setDialog({ kind: 'plan' }) }] : []),
          ]}
        />
      }
    >
      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <p className="text-body-md text-on-surface-variant">Cargando…</p>}
      {data && (
        <Content
          {...data}
          groupId={groupId}
          periodId={periodId}
          canWrite={canWrite}
          canPlan={canPlan}
          canInform={canInform}
          onAction={setDialog}
          onChange={load}
        />
      )}
      {dialog?.kind === 'reminders' && <RemindersDialog groupId={groupId} periodId={periodId} onClose={() => setDialog(null)} />}
      {data && dialog?.kind === 'inform' && (
        <ReportPaymentDialog groupId={groupId} year={data.s.period.year} contribution={dialog.contribution} onClose={() => setDialog(null)} onSaved={saved} />
      )}
      {data && dialog?.kind === 'movement' && (
        <MovementDialog
          groupId={groupId}
          periodId={periodId}
          contributions={data.c}
          year={data.s.period.year}
          balance={data.s.balance}
          preset={dialog.contributionId ? { contributionId: dialog.contributionId } : undefined}
          onClose={() => setDialog(null)}
          onSaved={saved}
        />
      )}
      {dialog?.kind === 'void' && <VoidDialog groupId={groupId} movement={dialog.movement} onClose={() => setDialog(null)} onSaved={saved} />}
      {data && dialog?.kind === 'plan' && (
        <PlanDialog groupId={groupId} periodId={periodId} year={data.s.period.year} onClose={() => setDialog(null)} onSaved={saved} />
      )}
      {dialog?.kind === 'plans' && <PlansDialog groupId={groupId} periodId={periodId} onClose={() => setDialog(null)} onSaved={saved} />}
      {data && dialog?.kind === 'correct' && (
        <ContributionDialog
          groupId={groupId}
          year={data.s.period.year}
          contribution={dialog.contribution}
          informed={data.r.some((x) => x.status === 'PENDING' && x.contributionId === dialog.contribution.id)}
          onClose={() => setDialog(null)}
          onSaved={saved}
        />
      )}
    </AppShell>
  );
}

function Content({
  s,
  c,
  m,
  r,
  g,
  closure,
  groupId,
  periodId,
  canWrite,
  canPlan,
  canInform,
  onAction,
  onChange,
}: {
  s: Summary;
  c: Contribution[];
  m: Movement[];
  r: PaymentReport[];
  g?: GroupItem;
  closure: Closure;
  groupId: string;
  periodId: string;
  canWrite: boolean;
  canPlan: boolean;
  canInform: boolean;
  onAction: (d: DialogState) => void;
  onChange: () => void;
}) {
  const rate = s.collection.collectionRate;
  const informed = new Set(r.filter((x) => x.status === 'PENDING').map((x) => x.contributionId));
  const mv = useMovementFilters(m);
  return (
    <>
      {s.period.status === 'CLOSED' && (
        <Card className="flex flex-col gap-gutter-sm">
          <h2 className="font-headline font-semibold text-title-md text-on-surface">Período cerrado</h2>
          <p className="text-body-md text-on-surface-variant">
            Saldo final {formatClp(closure.finalBalance ?? s.balance)}. Puedes consultarlo y descargar su rendición, pero no modificarlo.
          </p>
          {closure.allocations && closure.allocations.length > 0 && (
            <ul className="flex flex-wrap gap-gutter-sm">
              {closure.allocations.map((a) => (
                <li key={a.id} className="px-3 py-1 rounded-full bg-secondary-container text-on-secondary-container text-label-sm tabular-nums">
                  {SurplusDestinationLabel[a.destination]}: {formatClp(a.amount)}{a.note ? ` (${a.note})` : ''}
                </li>
              ))}
            </ul>
          )}
          {closure.notes && <p className="text-body-md text-on-surface-variant">{closure.notes}</p>}
        </Card>
      )}

      <section aria-label="Indicadores financieros" className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
        <Kpi label="Saldo disponible">
          <div>
            <p className={`font-headline text-display-lg tabular-nums ${s.balance < 0 ? "text-error" : "text-on-surface"}`}>{formatClp(s.balance)}</p>
            <p className="text-body-md text-on-surface-variant mt-1 tabular-nums">Fondo inicial {formatClp(s.openingBalance)}</p>
          </div>
        </Kpi>
        <Kpi label="Recaudación del período">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-gutter-sm">
              <p className="font-headline text-display-lg text-on-surface tabular-nums">{rate.toLocaleString('es-CL')}%</p>
              <span className="text-body-md text-warning tabular-nums">Por cobrar: {formatClp(s.collection.pending)}</span>
            </div>
            <div className="w-full h-2 rounded-full bg-surface-container overflow-hidden" role="progressbar" aria-valuenow={rate} aria-valuemin={0} aria-valuemax={100} aria-label="Porcentaje de recaudación">
              <div className="h-full bg-secondary rounded-full" style={{ width: `${Math.min(rate, 100)}%` }} />
            </div>
          </div>
        </Kpi>
        <Kpi label={`Flujo acumulado ${s.period.year}`}>
          <div className="grid grid-cols-2 gap-gutter-md">
            <div>
              <span className="text-label-sm text-on-surface-variant">Ingresos</span>
              <p className="font-headline font-semibold text-headline-md text-secondary tabular-nums">{s.totalIncome > 0 ? "+" : ""}{formatClp(s.totalIncome)}</p>
            </div>
            <div className="border-l border-outline-variant/50 pl-gutter-md">
              <span className="text-label-sm text-on-surface-variant">Egresos</span>
              <p className="font-headline font-semibold text-headline-md text-error tabular-nums">{s.totalExpense > 0 ? "−" : ""}{formatClp(s.totalExpense)}</p>
            </div>
          </div>
        </Kpi>
      </section>

      <PaymentReportsCard groupId={groupId} reports={r} canReview={canWrite} onChange={onChange} />
      <Contributions
        c={c}
        groupId={groupId}
        periodId={periodId}
        groupName={g?.name ?? 'el curso'}
        canWrite={canWrite}
        canCollect={canPlan || canWrite}
        canRemind={canPlan}
        canCorrect={canPlan}
        seesAll={can(g?.roles ?? [], Permission.CONTRIBUTIONS_READ_ALL)}
        canInform={canInform}
        informed={informed}
        onAction={onAction}
      />

      <Card className="p-0! overflow-hidden">
        <header className="px-gutter-lg pt-gutter-lg pb-gutter-md">
          <h2 className="font-headline font-semibold text-title-md text-on-surface">Ingresos y egresos</h2>
          <p className="text-body-md text-on-surface-variant">Los movimientos anulados se conservan para mantener la trazabilidad.</p>
          {m.length > 0 && <MovementFilters f={mv} />}
        </header>
        <div className="relative overflow-x-auto">
          <table className="w-full">
            <thead className="bg-surface-container-low border-y border-outline-variant/60">
              <tr>
                <th className={th}>Fecha</th>
                <th className={th}>Descripción</th>
                <th className={th}>Categoría</th>
                <th className={th}>Respaldo</th>
                <th className={`${th} text-right`}>Monto</th>
                {canWrite && <th className={th}><span className="sr-only">Acciones</span></th>}
              </tr>
            </thead>
            <tbody>
              {m.length === 0 && (
                <tr><td colSpan={canWrite ? 6 : 5} className={`${td} text-on-surface-variant`}>Aún no hay movimientos en este período.</td></tr>
              )}
              {m.length > 0 && mv.rows.length === 0 && (
                <tr><td colSpan={canWrite ? 6 : 5} className={`${td} text-on-surface-variant`}>Ningún movimiento coincide con el filtro.</td></tr>
              )}
              {mv.rows.map((x) => {
                const voided = x.status === 'VOIDED';
                const color = voided ? 'text-on-surface-variant line-through' : x.type === 'INCOME' ? 'text-secondary' : 'text-error';
                return (
                  <tr key={x.id} className={`border-b border-outline-variant/40 last:border-0 ${voided ? 'bg-surface-container-low/60' : ''}`}>
                    <td className={`${td} text-on-surface-variant whitespace-nowrap`}>{shortDate(x.occurredOn)}</td>
                    <td className={`${td} text-on-surface`}>
                      <span className={voided ? 'line-through text-on-surface-variant' : ''}>{x.description}</span>
                      {x.family && <span className="block text-label-sm font-normal text-on-surface-variant">{x.family.displayName}</span>}
                      {x.activity && (
                        <a
                          href={`/g/${groupId}/p/${periodId}/actividades`}
                          className="ml-2 inline-block px-2 py-0.5 rounded-full bg-primary-container text-on-primary-container text-label-sm hover:opacity-90"
                          title="Movimiento asociado a una actividad"
                        >
                          {x.activity.name}
                        </a>
                      )}
                      {voided && (
                        <span className="ml-2 inline-block px-2 py-0.5 rounded-full bg-error-container text-on-error-container text-label-sm">
                          Anulado: {x.voidReason}
                        </span>
                      )}
                    </td>
                    <td className={`${td} text-on-surface-variant`}>{x.category?.name ?? 'Pago de aporte'}</td>
                    <td className={td}>
                      <Receipts groupId={groupId} movement={x} canUpload={canWrite && !voided} canSeeInformed={canWrite} onChange={onChange} />
                    </td>
                    <td className={`${td} text-right tabular-nums whitespace-nowrap ${color}`}>
                      {x.type === 'INCOME' ? '+' : '−'}{formatClp(x.amount)}
                    </td>
                    {canWrite && (
                      <td className={`${td} text-right`}>
                        {!voided && <button onClick={() => onAction({ kind: 'void', movement: x })} className={`${buttonGhost} text-error!`}>Anular</button>}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
            {mv.rows.length > 0 && mv.filtered && (
              <tfoot className="border-t border-outline-variant/60 bg-surface-container-low">
                <tr>
                  <td colSpan={canWrite ? 6 : 5} className={`${td} text-label-sm text-on-surface-variant`}>
                    {mv.rows.length} de {m.length} movimientos · Ingresos <span className="text-secondary tabular-nums">{formatClp(mv.income)}</span> · Egresos{' '}
                    <span className="text-error tabular-nums">{formatClp(mv.expense)}</span> · Neto <span className="tabular-nums">{formatClp(mv.income - mv.expense)}</span>
                    <span className="font-normal"> (sin anulados)</span>
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </Card>
    </>
  );
}

function Receipts({
  groupId,
  movement,
  canUpload,
  canSeeInformed,
  onChange,
}: {
  groupId: string;
  movement: Movement;
  canUpload: boolean;
  canSeeInformed: boolean;
  onChange: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      await uploadFile(`/groups/${groupId}/movements/${movement.id}/receipts`, file);
      onChange();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      {movement.receipts.map((r, i) =>
        r.purgedAt ? (
          <span key={r.id} className="text-label-sm font-normal text-on-surface-variant" title="Se eliminó junto con los datos personales de la familia">Comprobante eliminado</span>
        ) : (
        <a
          key={r.id}
          href={`${API_URL}/groups/${groupId}/receipts/${r.id}`}
          target="_blank"
          rel="noreferrer"
          title={r.fileName}
          className="px-2.5 py-0.5 rounded-full bg-secondary-container text-on-secondary-container text-label-sm hover:opacity-90"
        >
          {movement.receipts.length > 1 ? `Comprobante ${i + 1}` : 'Comprobante'}
        </a>
        ),
      )}
      {movement.paymentReport?.purgedAt && <span className="text-label-sm font-normal text-on-surface-variant" title="Se eliminó junto con los datos personales de quien pagó">Comprobante eliminado</span>}
      {movement.paymentReport &&
        !movement.paymentReport.purgedAt &&
        (canSeeInformed ? (
          <a
            href={`${API_URL}/groups/${groupId}/payment-reports/${movement.paymentReport.id}/file`}
            target="_blank"
            rel="noreferrer"
            className="px-2.5 py-0.5 rounded-full bg-secondary-container text-on-secondary-container text-label-sm hover:opacity-90"
          >
            Comprobante informado
          </a>
        ) : (
          <span className="text-label-sm font-normal text-on-surface-variant" title="Lo ven tesorería y la familia que pagó">Comprobante privado</span>
        ))}
      {canUpload && (
        <label className={`${buttonGhost} cursor-pointer`}>
          {busy ? 'Subiendo…' : movement.receipts.length ? '+ Otro' : 'Adjuntar'}
          <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" onChange={onFile} disabled={busy} />
        </label>
      )}
      {!canUpload && movement.receipts.length === 0 && !movement.paymentReport && <span className="text-label-sm font-normal text-on-surface-variant">Sin respaldo</span>}
      {error && <span className="text-label-sm text-error">{error}</span>}
    </div>
  );
}

type FamilyFilter = 'debt' | 'ok' | 'all';
const familyFilters: [FamilyFilter, string][] = [
  ['debt', 'Con deuda'],
  ['ok', 'Al día'],
  ['all', 'Todas'],
];

const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const billable = (x: Contribution) => x.status !== 'EXEMPT' && x.status !== 'VOID';

interface FamilyRow {
  familyId: string;
  name: string;
  items: Contribution[];
  paid: number;
  /** Saldo de cuotas ya vencidas. */
  overdue: number;
  overdueCount: number;
  /** Saldo de cuotas que aún no vencen. */
  upcoming: number;
}

function summarizeFamilies(items: Contribution[], today: string): FamilyRow[] {
  const map = new Map<string, FamilyRow>();
  for (const x of items) {
    const row = map.get(x.familyId) ?? { familyId: x.familyId, name: x.family.displayName, items: [], paid: 0, overdue: 0, overdueCount: 0, upcoming: 0 };
    row.items.push(x);
    if (billable(x)) {
      row.paid += x.expectedAmount - x.pending;
      if (x.pending > 0 && x.dueDate.slice(0, 10) < today) {
        row.overdue += x.pending;
        row.overdueCount += 1;
      } else row.upcoming += x.pending;
    }
    map.set(x.familyId, row);
  }
  return [...map.values()].sort((a, b) => b.overdue - a.overdue || a.name.localeCompare(b.name, 'es'));
}

/**
 * Aportes agrupados por familia: una fila con lo pagado, la deuda vencida y las cuotas
 * atrasadas, que se expande al detalle. Parte mostrando las familias con deuda.
 * El apoderado (que solo ve su familia) ve directamente el detalle de sus cuotas.
 */
function Contributions({
  c,
  groupId,
  periodId,
  groupName,
  canWrite,
  canCollect,
  canRemind,
  canCorrect,
  seesAll,
  canInform,
  informed,
  onAction,
}: {
  c: Contribution[];
  groupId: string;
  periodId: string;
  groupName: string;
  canWrite: boolean;
  canCollect: boolean;
  canRemind: boolean;
  canCorrect: boolean;
  seesAll: boolean;
  canInform: boolean;
  informed: Set<string>;
  onAction: (d: DialogState) => void;
}) {
  const today = todayInChile();
  const [filter, setFilter] = useState<FamilyFilter>('debt');
  const [concept, setConcept] = useState('');
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const concepts = useMemo(() => [...new Set(c.map((x) => x.concept))], [c]);
  const scoped = useMemo(() => (concept ? c.filter((x) => x.concept === concept) : c), [c, concept]);
  const families = useMemo(() => summarizeFamilies(scoped, today), [scoped, today]);
  const totals = useMemo(() => {
    const collected = families.reduce((a, f) => a + f.paid, 0);
    const overdue = families.reduce((a, f) => a + f.overdue, 0);
    const upcoming = families.reduce((a, f) => a + f.upcoming, 0);
    const upToDate = families.filter((f) => f.overdue === 0).length;
    return { collected, overdue, upcoming, upToDate, count: families.length };
  }, [families]);
  const rows = useMemo(() => {
    const q = fold(query.trim());
    return families.filter((f) => (filter === 'all' || (filter === 'debt' ? f.overdue > 0 : f.overdue === 0)) && (!q || fold(f.name).includes(q)));
  }, [families, filter, query]);

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /** Mensaje de cobro con todo lo vencido o por vencer de esa familia (no de otras). */
  function whatsappFor(f: FamilyRow) {
    const own = c.filter((y) => y.familyId === f.familyId).map((y) => ({ concept: y.concept, dueDate: y.dueDate, pending: y.pending }));
    const due = selectDueForReminder(own, today);
    const items = due.length ? due : own.filter((y) => y.pending > 0);
    const link = typeof window !== 'undefined' ? `${window.location.origin}/g/${groupId}/p/${periodId}` : undefined;
    return whatsappUrl(whatsappReminderText({ familyName: f.name, groupName, items, link, today }));
  }

  function itemActions(x: Contribution) {
    const correct = canCorrect && x.status !== 'VOID' && (
      <button onClick={() => onAction({ kind: 'correct', contribution: x })} className={buttonGhost} title="Editar monto o vencimiento, eximir o anular">Corregir</button>
    );
    if (x.pending <= 0) return correct || null;
    return (
      <>
        {canWrite && <button onClick={() => onAction({ kind: 'movement', contributionId: x.id })} className={buttonGhost}>Registrar pago</button>}
        {canInform && !canWrite &&
          (informed.has(x.id) ? (
            <span className="text-label-sm font-normal text-on-surface-variant">Pago en revisión</span>
          ) : (
            <button onClick={() => onAction({ kind: 'inform', contribution: x })} className={buttonGhost}>Informar pago</button>
          ))}
        {correct}
      </>
    );
  }

  const conceptSelect = concepts.length > 1 && (
    <select aria-label="Filtrar por cuota o concepto" value={concept} onChange={(e) => setConcept(e.target.value)} className={`${inputClass} md:w-60`}>
      <option value="">Todas las cuotas</option>
      {concepts.map((k) => (
        <option key={k} value={k}>{k}</option>
      ))}
    </select>
  );

  // Apoderado: detalle de las cuotas de su familia.
  if (!seesAll) {
    const items = scoped;
    return (
      <Card className="p-0! overflow-hidden">
        <header className="px-gutter-lg pt-gutter-lg pb-gutter-md flex flex-col gap-gutter-md">
          <div>
            <h2 className="font-headline font-semibold text-title-md text-on-surface">Mis cuotas</h2>
            <p className="text-body-md text-on-surface-variant">
              {totals.overdue > 0 ? `Tienes ${formatClp(totals.overdue)} vencido. ` : 'Estás al día. '}
              {totals.upcoming > 0 ? `Por vencer: ${formatClp(totals.upcoming)}.` : ''}
            </p>
          </div>
          {conceptSelect}
        </header>
        <div className="relative overflow-x-auto">
          <table className="w-full">
            <thead className="bg-surface-container-low border-y border-outline-variant/60">
              <tr>
                <th className={th}>Concepto</th>
                <th className={th}>Vence</th>
                <th className={`${th} text-right`}>Monto</th>
                <th className={`${th} text-right`}>Por pagar</th>
                <th className={th}>Estado</th>
                <th className={th}><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 && (
                <tr><td colSpan={6} className={`${td} text-on-surface-variant`}>Aún no hay cuotas en este período.</td></tr>
              )}
              {items.map((x) => (
                <tr key={x.id} className="border-b border-outline-variant/40 last:border-0">
                  <td className={`${td} text-on-surface`}>{x.concept}</td>
                  <td className={`${td} text-on-surface-variant`}>{shortDate(x.dueDate)}</td>
                  <td className={`${td} text-right tabular-nums`}>{formatClp(x.expectedAmount)}</td>
                  <td className={`${td} text-right tabular-nums ${x.pending > 0 ? 'text-warning' : 'text-on-surface-variant'}`}>{formatClp(x.pending)}</td>
                  <td className={td}><StatusChip status={x.status} /></td>
                  <td className={`${td} text-right whitespace-nowrap`}>{itemActions(x)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-0! overflow-hidden">
      <header className="px-gutter-lg pt-gutter-lg pb-gutter-md flex flex-col gap-gutter-md">
        <div>
          <div className="flex flex-wrap items-start justify-between gap-gutter-sm">
            <h2 className="font-headline font-semibold text-title-md text-on-surface">Aportes y cuotas</h2>
            <div className="flex flex-wrap gap-1">
            {canCorrect && (
              <button type="button" onClick={() => onAction({ kind: 'plans' })} className={buttonGhost} title="Ver los cobros creados y anular uno completo si se cargó mal">
                Cobros
              </button>
            )}
            {canRemind && (
              <button type="button" onClick={() => onAction({ kind: 'reminders' })} className={buttonGhost} title="Prepara mensajes de cobro para las familias con cuotas vencidas o por vencer">
                Recordatorios
              </button>
            )}
            </div>
          </div>
          <p className="text-body-md text-on-surface-variant">Compromisos de pago por familia. No cuentan en el saldo hasta que se pagan. La deuda considera solo cuotas vencidas.</p>
        </div>
        {c.length > 0 && (
          <div className="flex flex-col md:flex-row md:items-center gap-gutter-sm">
            <div role="group" aria-label="Filtrar familias" className="flex flex-wrap gap-1 p-1 rounded-full bg-surface-container-low border border-outline-variant/60 w-fit">
              {familyFilters.map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={filter === k}
                  onClick={() => setFilter(k)}
                  className={`px-3 py-1.5 rounded-full text-label-sm transition-colors duration-[120ms] ${filter === k ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {conceptSelect}
            <input type="search" aria-label="Buscar familia" placeholder="Buscar familia" value={query} onChange={(e) => setQuery(e.target.value)} className={`${inputClass} md:w-56`} />
          </div>
        )}
      </header>
      <div className="relative overflow-x-auto">
        <table className="w-full">
          <thead className="bg-surface-container-low border-y border-outline-variant/60">
            <tr>
              <th className={th}>Familia</th>
              <th className={`${th} text-right`}>Pagado</th>
              <th className={`${th} text-right`}>Deuda vencida</th>
              <th className={`${th} text-right`}>Atrasadas</th>
              <th className={th}>Estado</th>
              <th className={th}><span className="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody>
            {c.length === 0 && (
              <tr><td colSpan={6} className={`${td} text-on-surface-variant`}>Aún no hay aportes en este período.</td></tr>
            )}
            {c.length > 0 && rows.length === 0 && (
              <tr><td colSpan={6} className={`${td} text-on-surface-variant`}>{filter === 'debt' && !query ? 'Ninguna familia tiene cuotas vencidas.' : 'Ninguna familia coincide con el filtro.'}</td></tr>
            )}
            {rows.map((f) => {
              const open = expanded.has(f.familyId);
              return (
                <FamilyRows key={f.familyId} f={f} open={open} onToggle={() => toggle(f.familyId)} whatsapp={canCollect && f.overdue + f.upcoming > 0 ? whatsappFor(f) : undefined} itemActions={itemActions} />
              );
            })}
          </tbody>
          {rows.length > 0 && rows.length < families.length && (
            <tfoot className="border-t border-outline-variant/60 bg-surface-container-low">
              <tr>
                <td colSpan={6} className={`${td} text-label-sm text-on-surface-variant`}>Mostrando {rows.length} de {families.length} familias</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </Card>
  );
}

function FamilyRows({
  f,
  open,
  onToggle,
  whatsapp,
  itemActions,
}: {
  f: FamilyRow;
  open: boolean;
  onToggle: () => void;
  whatsapp?: string;
  itemActions: (x: Contribution) => React.ReactNode;
}) {
  const late = f.overdue > 0;
  const active = f.items.filter((x) => x.status !== 'VOID').length;
  return (
    <>
      <tr className={`border-b border-outline-variant/40 hover:bg-surface-container-low/60 ${open ? 'bg-surface-container-low/60' : ''}`}>
        <td className={td}>
          <button type="button" onClick={onToggle} aria-expanded={open} className="flex items-center gap-2 text-on-surface text-left">
            <span aria-hidden className={`inline-block text-on-surface-variant transition-transform duration-[120ms] ${open ? 'rotate-90' : ''}`}>›</span>
            {f.name}
            <span className="text-label-sm font-normal text-on-surface-variant">({active} cuota{active === 1 ? '' : 's'})</span>
          </button>
        </td>
        <td className={`${td} text-right tabular-nums text-on-surface-variant`}>{formatClp(f.paid)}</td>
        <td className={`${td} text-right tabular-nums ${late ? 'text-warning' : 'text-on-surface-variant'}`}>{formatClp(f.overdue)}</td>
        <td className={`${td} text-right tabular-nums ${late ? 'text-warning' : 'text-on-surface-variant'}`}>{f.overdueCount}</td>
        <td className={td}>
          <span className={`inline-block px-2.5 py-0.5 rounded-full text-label-sm whitespace-nowrap ${late ? 'bg-warning-container text-on-warning-container' : 'bg-secondary-container text-on-secondary-container'}`}>
            {late ? 'Con deuda' : 'Al día'}
          </span>
        </td>
        <td className={`${td} text-right whitespace-nowrap`}>
          {whatsapp && <a href={whatsapp} target="_blank" rel="noreferrer" className={buttonGhost} title="Abre WhatsApp con el mensaje de cobro; tú eliges el contacto">WhatsApp</a>}
          <button type="button" onClick={onToggle} className={buttonGhost}>{open ? 'Ocultar' : 'Ver cuotas'}</button>
        </td>
      </tr>
      {open &&
        f.items.map((x) => (
          <tr key={x.id} className="border-b border-outline-variant/40 bg-surface-container-low/30 text-body-md">
            <td className={`${td} pl-10 text-on-surface`}>
              {x.concept}
              <span className="block text-label-sm font-normal text-on-surface-variant">Vence {shortDate(x.dueDate)} · {formatClp(x.expectedAmount)}</span>
              {(x.voidReason || x.exemptReason) && (
                <span className="block text-label-sm font-normal text-on-surface-variant">Motivo: {x.voidReason ?? x.exemptReason}</span>
              )}
            </td>
            <td className={`${td} text-right tabular-nums text-on-surface-variant`}>{formatClp(billable(x) ? x.expectedAmount - x.pending : 0)}</td>
            <td className={`${td} text-right tabular-nums ${x.pending > 0 ? 'text-warning' : 'text-on-surface-variant'}`} colSpan={2}>
              {x.pending > 0 ? `Por pagar ${formatClp(x.pending)}` : '—'}
            </td>
            <td className={td}><StatusChip status={x.status} /></td>
            <td className={`${td} text-right whitespace-nowrap`}>{itemActions(x)}</td>
          </tr>
        ))}
    </>
  );
}

type MovementSort = 'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc';
type MovementKind = 'all' | 'INCOME' | 'EXPENSE';
type DateRange = 'all' | '30d' | 'month';

const monthLabel = (ym: string) => {
  const [y, mo] = ym.split('-').map(Number);
  const t = new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString('es-CL', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const categoryOf = (x: Movement) => x.category?.name ?? 'Pago de aporte';

/** Filtros rápidos de movimientos: período (mes o últimos 30 días), tipo, categoría y orden. */
function useMovementFilters(m: Movement[]) {
  const [range, setRange] = useState<DateRange>('all');
  const [month, setMonth] = useState('');
  const [kind, setKind] = useState<MovementKind>('all');
  const [category, setCategory] = useState('');
  const [activity, setActivity] = useState('');
  const [family, setFamily] = useState('');
  const [sort, setSort] = useState<MovementSort>('date-desc');
  const [since] = useState(() => new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
  const months = useMemo(() => [...new Set(m.map((x) => x.occurredOn.slice(0, 7)))].sort().reverse(), [m]);
  const categories = useMemo(() => [...new Set(m.map(categoryOf))].sort((a, b) => a.localeCompare(b, 'es')), [m]);
  const activities = useMemo(() => {
    const map = new Map<string, string>();
    for (const x of m) if (x.activity) map.set(x.activity.id, x.activity.name);
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'));
  }, [m]);
  const families = useMemo(() => {
    const map = new Map<string, string>();
    for (const x of m) if (x.family) map.set(x.family.id, x.family.displayName);
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'));
  }, [m]);
  const rows = useMemo(() => {
    const out = m.filter(
      (x) =>
        (range === 'all' || (range === 'month' ? !month || x.occurredOn.startsWith(month) : x.occurredOn.slice(0, 10) >= since)) &&
        (kind === 'all' || x.type === kind) &&
        (!category || categoryOf(x) === category) &&
        (!activity || (activity === 'any' ? !!x.activity : x.activity?.id === activity)) &&
        (!family || x.family?.id === family),
    );
    const cmp: Record<MovementSort, (a: Movement, b: Movement) => number> = {
      'date-desc': (a, b) => b.occurredOn.localeCompare(a.occurredOn),
      'date-asc': (a, b) => a.occurredOn.localeCompare(b.occurredOn),
      'amount-desc': (a, b) => b.amount - a.amount,
      'amount-asc': (a, b) => a.amount - b.amount,
    };
    return [...out].sort(cmp[sort]);
  }, [m, range, month, kind, category, activity, family, sort, since]);
  const confirmed = rows.filter((x) => x.status === 'CONFIRMED');
  const income = confirmed.filter((x) => x.type === 'INCOME').reduce((a, x) => a + x.amount, 0);
  const expense = confirmed.filter((x) => x.type === 'EXPENSE').reduce((a, x) => a + x.amount, 0);
  const filtered = range !== 'all' || kind !== 'all' || !!category || !!activity || !!family;
  return { range, setRange, month, setMonth, months, kind, setKind, category, setCategory, categories, activity, setActivity, activities, family, setFamily, families, sort, setSort, rows, income, expense, filtered };
}

function MovementFilters({ f }: { f: ReturnType<typeof useMovementFilters> }) {
  const kinds: [MovementKind, string][] = [
    ['all', 'Todos'],
    ['INCOME', 'Ingresos'],
    ['EXPENSE', 'Egresos'],
  ];
  const periodValue = f.range === 'month' ? f.month : f.range;
  return (
    <div className="mt-gutter-md flex flex-col md:flex-row md:flex-wrap md:items-center gap-gutter-sm">
      <div role="group" aria-label="Filtrar por tipo" className="flex flex-wrap gap-1 p-1 rounded-full bg-surface-container-low border border-outline-variant/60 w-fit">
        {kinds.map(([k, label]) => (
          <button
            key={k}
            type="button"
            aria-pressed={f.kind === k}
            onClick={() => f.setKind(k)}
            className={`px-3 py-1.5 rounded-full text-label-sm transition-colors duration-[120ms] ${f.kind === k ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <select
        aria-label="Filtrar por fecha"
        value={periodValue}
        onChange={(e) => {
          const v = e.target.value;
          if (v === 'all' || v === '30d') {
            f.setRange(v);
            f.setMonth('');
          } else {
            f.setRange('month');
            f.setMonth(v);
          }
        }}
        className={`${inputClass} md:w-52`}
      >
        <option value="all">Todo el período</option>
        <option value="30d">Últimos 30 días</option>
        {f.months.map((ym) => (
          <option key={ym} value={ym}>{monthLabel(ym)}</option>
        ))}
      </select>
      <select aria-label="Filtrar por categoría" value={f.category} onChange={(e) => f.setCategory(e.target.value)} className={`${inputClass} md:w-52`}>
        <option value="">Todas las categorías</option>
        {f.categories.map((c) => (
          <option key={c} value={c}>{c}</option>
        ))}
      </select>
      {f.activities.length > 0 && (
        <select aria-label="Filtrar por actividad" value={f.activity} onChange={(e) => f.setActivity(e.target.value)} className={`${inputClass} md:w-52`}>
          <option value="">Todas las actividades</option>
          <option value="any">Solo con actividad</option>
          {f.activities.map(([id, name]) => (
            <option key={id} value={id}>{name}</option>
          ))}
        </select>
      )}
      {f.families.length > 1 && (
        <select aria-label="Filtrar por familia" value={f.family} onChange={(e) => f.setFamily(e.target.value)} className={`${inputClass} md:w-52`}>
          <option value="">Todas las familias</option>
          {f.families.map(([id, name]) => (
            <option key={id} value={id}>{name}</option>
          ))}
        </select>
      )}
      <select aria-label="Ordenar" value={f.sort} onChange={(e) => f.setSort(e.target.value as MovementSort)} className={`${inputClass} md:w-52`}>
        <option value="date-desc">Más recientes</option>
        <option value="date-asc">Más antiguos</option>
        <option value="amount-desc">Monto mayor a menor</option>
        <option value="amount-asc">Monto menor a mayor</option>
      </select>
    </div>
  );
}
