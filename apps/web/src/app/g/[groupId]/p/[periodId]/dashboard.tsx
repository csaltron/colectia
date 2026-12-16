'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { buttonGhost, buttonPrimary, buttonSecondary, Card, inputClass, Notice, StatusChip } from '@/components/ui';
import { api, API_URL, uploadFile } from '@/lib/api';
import { CloseDialog, MovementDialog, PlanDialog, ReportDialog, VoidDialog } from './forms';
import { PaymentReportsCard, RemindersCard, ReportPaymentDialog, type PaymentReport } from './cobranza';
import { useRouter } from 'next/navigation';
import { groupLinks } from '@/components/nav';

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
  receipts: { id: string; fileName: string }[];
  paymentReport: { id: string } | null;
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
  | { kind: 'report' }
  | { kind: 'close' }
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
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);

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

  const saved = () => {
    setDialog(null);
    load();
  };
  const roles = data?.g?.roles ?? [];
  const open = data?.s.period.status !== 'CLOSED';
  const canWrite = open && can(roles, Permission.MOVEMENTS_WRITE);
  const canPlan = open && can(roles, Permission.CONTRIBUTIONS_MANAGE);
  const canClose = open && can(roles, Permission.PERIOD_MANAGE);
  const canInform = open && can(roles, Permission.PAYMENTS_REPORT);

  const context: ShellContext | undefined = data
    ? {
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
        <>
          {data && <button onClick={() => setDialog({ kind: 'report' })} className={buttonSecondary}>Rendición</button>}
          {canClose && <button onClick={() => setDialog({ kind: 'close' })} className={buttonSecondary}>Cerrar período</button>}
          {canPlan && <button onClick={() => setDialog({ kind: 'plan' })} className={buttonSecondary}>Nueva cuota</button>}
          {canWrite && <button onClick={() => setDialog({ kind: 'movement' })} className={buttonPrimary}>+ Nuevo movimiento</button>}
        </>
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
          open={open}
          onAction={setDialog}
          onChange={load}
        />
      )}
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
      {data && dialog?.kind === 'close' && (
        <CloseDialog
          groupId={groupId}
          periodId={periodId}
          year={data.s.period.year}
          balance={data.s.balance}
          onClose={() => setDialog(null)}
          onSaved={(next) => {
            setDialog(null);
            load();
            if (next && window.confirm('Período cerrado. ¿Ir al período siguiente, que recibió el traspaso?')) router.push(`/g/${groupId}/p/${next}`);
          }}
        />
      )}
      {data && dialog?.kind === 'report' && (
        <ReportDialog groupId={groupId} periodId={periodId} year={data.s.period.year} onClose={() => setDialog(null)} />
      )}
      {data && dialog?.kind === 'plan' && (
        <PlanDialog groupId={groupId} periodId={periodId} year={data.s.period.year} onClose={() => setDialog(null)} onSaved={saved} />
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
  open,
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
  open: boolean;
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

      {canPlan && <RemindersCard groupId={groupId} periodId={periodId} open={open} />}
      <PaymentReportsCard groupId={groupId} reports={r} canReview={canWrite} onChange={onChange} />
      <Contributions
        c={c}
        groupId={groupId}
        periodId={periodId}
        groupName={g?.name ?? 'el curso'}
        canWrite={canWrite}
        canCollect={canPlan || canWrite}
        canInform={canInform}
        informed={informed}
        onAction={onAction}
      />

      <Card className="p-0! overflow-hidden">
        <header className="px-gutter-lg pt-gutter-lg pb-gutter-md">
          <h2 className="font-headline font-semibold text-title-md text-on-surface">Ingresos y egresos</h2>
          <p className="text-body-md text-on-surface-variant">Los movimientos anulados se conservan para mantener la trazabilidad.</p>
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
              {m.map((x) => {
                const voided = x.status === 'VOIDED';
                const color = voided ? 'text-on-surface-variant line-through' : x.type === 'INCOME' ? 'text-secondary' : 'text-error';
                return (
                  <tr key={x.id} className={`border-b border-outline-variant/40 last:border-0 ${voided ? 'bg-surface-container-low/60' : ''}`}>
                    <td className={`${td} text-on-surface-variant whitespace-nowrap`}>{shortDate(x.occurredOn)}</td>
                    <td className={`${td} text-on-surface`}>
                      <span className={voided ? 'line-through text-on-surface-variant' : ''}>{x.description}</span>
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
      {movement.receipts.map((r, i) => (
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
      ))}
      {movement.paymentReport &&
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

type StatusFilter = 'debt' | 'all' | 'paid' | 'other';
const statusFilters: [StatusFilter, string][] = [
  ['debt', 'Con deuda'],
  ['paid', 'Pagadas'],
  ['other', 'Exentas o anuladas'],
  ['all', 'Todas'],
];

function matchesStatus(x: Contribution, f: StatusFilter) {
  if (f === 'all') return true;
  if (f === 'debt') return x.pending > 0;
  if (f === 'paid') return x.status === 'PAID';
  return x.status === 'EXEMPT' || x.status === 'VOID';
}

const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Aportes con filtro por estado, concepto y familia. Parte mostrando solo lo que tiene deuda. */
function Contributions({
  c,
  groupId,
  periodId,
  groupName,
  canWrite,
  canCollect,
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
  canInform: boolean;
  informed: Set<string>;
  onAction: (d: DialogState) => void;
}) {
  const [status, setStatus] = useState<StatusFilter>('debt');
  const [concept, setConcept] = useState('');
  const [query, setQuery] = useState('');
  const concepts = useMemo(() => [...new Set(c.map((x) => x.concept))], [c]);
  const rows = useMemo(() => {
    const q = fold(query.trim());
    return c.filter((x) => matchesStatus(x, status) && (!concept || x.concept === concept) && (!q || fold(x.family.displayName).includes(q)));
  }, [c, status, concept, query]);
  const totalPending = rows.reduce((acc, x) => acc + x.pending, 0);
  const debtors = new Set(c.filter((x) => x.pending > 0).map((x) => x.familyId)).size;
  const showActions = canWrite || canInform || canCollect;
  const cols = showActions ? 7 : 6;

  /** Mensaje de cobro con todo lo vencido o por vencer de esa familia (no de otras). */
  function whatsappFor(x: Contribution) {
    const today = todayInChile();
    const own = c.filter((y) => y.familyId === x.familyId).map((y) => ({ concept: y.concept, dueDate: y.dueDate, pending: y.pending }));
    const due = selectDueForReminder(own, today);
    const items = due.length ? due : [{ concept: x.concept, dueDate: x.dueDate, pending: x.pending }];
    const link = typeof window !== 'undefined' ? `${window.location.origin}/g/${groupId}/p/${periodId}` : undefined;
    return whatsappUrl(whatsappReminderText({ familyName: x.family.displayName, groupName, items, link, today }));
  }

  return (
    <Card className="p-0! overflow-hidden">
      <header className="px-gutter-lg pt-gutter-lg pb-gutter-md flex flex-col gap-gutter-md">
        <div>
          <h2 className="font-headline font-semibold text-title-md text-on-surface">Aportes y cuotas</h2>
          <p className="text-body-md text-on-surface-variant">
            Compromisos de pago. No cuentan en el saldo hasta que se pagan.
            {canCollect && debtors > 0 ? ` ${debtors} familia(s) con deuda.` : ''}
          </p>
        </div>
        {c.length > 0 && (
          <div className="flex flex-col md:flex-row md:items-center gap-gutter-sm">
            <div role="group" aria-label="Filtrar por estado" className="flex flex-wrap gap-1 p-1 rounded-full bg-surface-container-low border border-outline-variant/60 w-fit">
              {statusFilters.map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={status === k}
                  onClick={() => setStatus(k)}
                  className={`px-3 py-1.5 rounded-full text-label-sm transition-colors duration-[120ms] ${status === k ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {concepts.length > 1 && (
              <select aria-label="Filtrar por concepto" value={concept} onChange={(e) => setConcept(e.target.value)} className={`${inputClass} md:w-56`}>
                <option value="">Todos los conceptos</option>
                {concepts.map((k) => (
                  <option key={k} value={k}>{k}</option>
                ))}
              </select>
            )}
            {canCollect && (
              <input type="search" aria-label="Buscar familia" placeholder="Buscar familia" value={query} onChange={(e) => setQuery(e.target.value)} className={`${inputClass} md:w-56`} />
            )}
          </div>
        )}
      </header>
      <div className="relative overflow-x-auto">
        <table className="w-full">
          <thead className="bg-surface-container-low border-y border-outline-variant/60">
            <tr>
              <th className={th}>Familia</th>
              <th className={th}>Concepto</th>
              <th className={th}>Vence</th>
              <th className={`${th} text-right`}>Monto</th>
              <th className={`${th} text-right`}>Por pagar</th>
              <th className={th}>Estado</th>
              {showActions && <th className={th}><span className="sr-only">Acciones</span></th>}
            </tr>
          </thead>
          <tbody>
            {c.length === 0 && (
              <tr><td colSpan={cols} className={`${td} text-on-surface-variant`}>Aún no hay aportes en este período.</td></tr>
            )}
            {c.length > 0 && rows.length === 0 && (
              <tr><td colSpan={cols} className={`${td} text-on-surface-variant`}>{status === 'debt' && !concept && !query ? 'No hay cuotas con deuda.' : 'Ningún aporte coincide con el filtro.'}</td></tr>
            )}
            {rows.map((x) => (
              <tr key={x.id} className="border-b border-outline-variant/40 last:border-0 hover:bg-surface-container-low/60">
                <td className={`${td} text-on-surface`}>{x.family.displayName}</td>
                <td className={`${td} text-on-surface`}>{x.concept}</td>
                <td className={`${td} text-on-surface-variant`}>{shortDate(x.dueDate)}</td>
                <td className={`${td} text-right tabular-nums`}>{formatClp(x.expectedAmount)}</td>
                <td className={`${td} text-right tabular-nums ${x.pending > 0 ? 'text-warning' : 'text-on-surface-variant'}`}>{formatClp(x.pending)}</td>
                <td className={td}><StatusChip status={x.status} /></td>
                {showActions && (
                  <td className={`${td} text-right whitespace-nowrap`}>
                    {x.pending > 0 && canWrite && (
                      <button onClick={() => onAction({ kind: 'movement', contributionId: x.id })} className={buttonGhost}>Registrar pago</button>
                    )}
                    {x.pending > 0 && canCollect && (
                      <a href={whatsappFor(x)} target="_blank" rel="noreferrer" className={buttonGhost} title="Abre WhatsApp con el mensaje de cobro; tú eliges el contacto">WhatsApp</a>
                    )}
                    {x.pending > 0 && canInform && !canWrite &&
                      (informed.has(x.id) ? (
                        <span className="text-label-sm font-normal text-on-surface-variant">Pago en revisión</span>
                      ) : (
                        <button onClick={() => onAction({ kind: 'inform', contribution: x })} className={buttonGhost}>Informar pago</button>
                      ))}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
          {rows.length > 0 && rows.length < c.length && (
            <tfoot className="border-t border-outline-variant/60 bg-surface-container-low">
              <tr>
                <td colSpan={4} className={`${td} text-label-sm text-on-surface-variant`}>Mostrando {rows.length} de {c.length}</td>
                <td className={`${td} text-right tabular-nums text-label-sm`}>{formatClp(totalPending)}</td>
                <td colSpan={cols - 5} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </Card>
  );
}
