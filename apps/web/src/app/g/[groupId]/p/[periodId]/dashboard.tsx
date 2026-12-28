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
import { buttonGhost, Card, inputClass, Notice, StatusChip, rowMeta, rowTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { MovementDialog, PlanDialog, VoidDialog } from './forms';
import { ContributionDialog, PlansDialog } from './corrections';
import { MovementsCard, type Movement } from './movements';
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
  const [data, setData] = useState<{ s: Summary; c: Contribution[]; g?: GroupItem; closure: Closure; r: PaymentReport[] } | null>(null);
  /** Cambia con cada recarga, para que la lista de movimientos vuelva a pedir su página. */
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const searchParams = useSearchParams();
  // Desde Miembros (familia recién creada) se llega con ?cobros=1 para abrir la lista de cobros.
  const [dialog, setDialog] = useState<DialogState>(() => (searchParams.has('cobros') ? { kind: 'plans' } : null));

  const load = useCallback(() => {
    const base = `/groups/${groupId}/periods/${periodId}`;
    Promise.all([
      api<Summary>(`${base}/summary`),
      api<Contribution[]>(`${base}/contributions`),
      api<GroupItem[]>('/me/groups'),
      api<Closure>(`${base}/closure`),
      api<PaymentReport[]>(`${base}/payment-reports`).catch(() => [] as PaymentReport[]),
    ])
      .then(([s, c, gs, closure, r]) => {
        setData({ s, c, g: gs.find((x) => x.id === groupId), closure, r });
        setVersion((v) => v + 1);
      })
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
          version={version}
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
  r,
  g,
  closure,
  version,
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
  r: PaymentReport[];
  g?: GroupItem;
  closure: Closure;
  version: number;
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

      <MovementsCard
        groupId={groupId}
        periodId={periodId}
        canWrite={canWrite}
        version={version}
        onVoid={(movement) => onAction({ kind: 'void', movement })}
        onChange={onChange}
      />
    </>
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
          <table className="stack-table w-full">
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
                  <td className={`${td} stack-title text-on-surface`}><span className={rowTitle}>{x.concept}</span></td>
                  <td data-label="Vence" className={`${td} order-1 md:order-none text-on-surface-variant`}>{shortDate(x.dueDate)}</td>
                  <td data-label="Monto" className={`${td} order-1 md:order-none text-right tabular-nums`}>{formatClp(x.expectedAmount)}</td>
                  <td data-label="Por pagar" className={`${td} order-1 md:order-none text-right tabular-nums ${x.pending > 0 ? 'text-warning' : 'text-on-surface-variant'}`}>{formatClp(x.pending)}</td>
                  <td className={`${td} stack-end`}><StatusChip status={x.status} /></td>
                  <td className={`${td} stack-actions order-2 md:order-none text-right whitespace-nowrap`}>{itemActions(x)}</td>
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
        <table className="stack-table w-full">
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
        <td className={`${td} stack-title`}>
          <button type="button" onClick={onToggle} aria-expanded={open} className="flex items-start gap-2 text-on-surface text-left">
            <span aria-hidden className={`inline-block text-on-surface-variant transition-transform duration-[120ms] ${open ? 'rotate-90' : ''}`}>›</span>
            <span>
              <span className={rowTitle}>{f.name}</span>
              <span className={rowMeta}>{active} cuota{active === 1 ? '' : 's'}</span>
            </span>
          </button>
        </td>
        <td data-label="Pagado" className={`${td} order-1 md:order-none text-right tabular-nums text-on-surface`}>{formatClp(f.paid)}</td>
        <td data-label="Deuda vencida" className={`${td} order-1 md:order-none text-right tabular-nums ${late ? 'text-warning' : 'text-on-surface-variant'}`}>{formatClp(f.overdue)}</td>
        <td data-label="Atrasadas" className={`${td} order-1 md:order-none text-right tabular-nums ${late ? 'text-warning' : 'text-on-surface-variant'}`}>{f.overdueCount}</td>
        <td className={`${td} stack-end`}>
          <span className={`inline-block px-2.5 py-0.5 rounded-full text-label-sm whitespace-nowrap ${late ? 'bg-warning-container text-on-warning-container' : 'bg-secondary-container text-on-secondary-container'}`}>
            {late ? 'Con deuda' : 'Al día'}
          </span>
        </td>
        <td className={`${td} stack-actions order-2 md:order-none text-right whitespace-nowrap`}>
          {whatsapp && <a href={whatsapp} target="_blank" rel="noreferrer" className={buttonGhost} title="Abre WhatsApp con el mensaje de cobro; tú eliges el contacto">WhatsApp</a>}
          <button type="button" onClick={onToggle} className={buttonGhost}>{open ? 'Ocultar' : 'Ver cuotas'}</button>
        </td>
      </tr>
      {open &&
        f.items.map((x) => (
          <tr key={x.id} className="border-b border-outline-variant/40 stack-nested bg-surface-container-low/30 text-body-md">
            <td className={`${td} stack-title pl-10 text-on-surface`}>
              <span className="text-label-lg">{x.concept}</span>
              <span className="block text-label-sm font-normal text-on-surface-variant">Vence {shortDate(x.dueDate)} · {formatClp(x.expectedAmount)}</span>
              {(x.voidReason || x.exemptReason) && (
                <span className="block text-label-sm font-normal text-on-surface-variant">Motivo: {x.voidReason ?? x.exemptReason}</span>
              )}
            </td>
            <td data-label="Pagado" className={`${td} order-1 md:order-none text-right tabular-nums text-on-surface`}>{formatClp(billable(x) ? x.expectedAmount - x.pending : 0)}</td>
            <td data-label="Por pagar" className={`${td} order-1 md:order-none text-right tabular-nums ${x.pending > 0 ? 'text-warning' : 'text-on-surface-variant'}`} colSpan={2}>
              {x.pending > 0 ? <><span className="hidden md:inline">Por pagar </span>{formatClp(x.pending)}</> : '—'}
            </td>
            <td className={`${td} stack-end`}><StatusChip status={x.status} /></td>
            <td className={`${td} stack-actions order-2 md:order-none text-right whitespace-nowrap`}>{itemActions(x)}</td>
          </tr>
        ))}
    </>
  );
}
