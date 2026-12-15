'use client';

import { useCallback, useEffect, useState } from 'react';
import { can, formatClp, Permission, SurplusDestinationLabel, type ContributionStatus, type Role, type SurplusDestination } from '@colectia/domain';
import { AppShell, type ShellContext } from '@/components/app-shell';
import { buttonGhost, buttonPrimary, buttonSecondary, Card, Notice, StatusChip } from '@/components/ui';
import { api, API_URL, uploadFile } from '@/lib/api';
import { CloseDialog, MovementDialog, PlanDialog, ReportDialog, VoidDialog } from './forms';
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
  const [data, setData] = useState<{ s: Summary; c: Contribution[]; m: Movement[]; g?: GroupItem; closure: Closure } | null>(null);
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
    ])
      .then(([s, c, m, gs, closure]) => setData({ s, c, m, g: gs.find((x) => x.id === groupId), closure }))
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
      {data && <Content {...data} groupId={groupId} canWrite={canWrite} onAction={setDialog} onChange={load} />}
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
  closure,
  groupId,
  canWrite,
  onAction,
  onChange,
}: {
  s: Summary;
  c: Contribution[];
  m: Movement[];
  closure: Closure;
  groupId: string;
  canWrite: boolean;
  onAction: (d: DialogState) => void;
  onChange: () => void;
}) {
  const rate = s.collection.collectionRate;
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

      <Card className="p-0! overflow-hidden">
        <header className="px-gutter-lg pt-gutter-lg pb-gutter-md">
          <h2 className="font-headline font-semibold text-title-md text-on-surface">Aportes y cuotas</h2>
          <p className="text-body-md text-on-surface-variant">Compromisos de pago. No cuentan en el saldo hasta que se pagan.</p>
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
                {canWrite && <th className={th}><span className="sr-only">Acciones</span></th>}
              </tr>
            </thead>
            <tbody>
              {c.length === 0 && (
                <tr><td colSpan={canWrite ? 7 : 6} className={`${td} text-on-surface-variant`}>Aún no hay aportes en este período.</td></tr>
              )}
              {c.map((x) => (
                <tr key={x.id} className="border-b border-outline-variant/40 last:border-0 hover:bg-surface-container-low/60">
                  <td className={`${td} text-on-surface`}>{x.family.displayName}</td>
                  <td className={`${td} text-on-surface`}>{x.concept}</td>
                  <td className={`${td} text-on-surface-variant`}>{shortDate(x.dueDate)}</td>
                  <td className={`${td} text-right tabular-nums`}>{formatClp(x.expectedAmount)}</td>
                  <td className={`${td} text-right tabular-nums ${x.pending > 0 ? 'text-warning' : 'text-on-surface-variant'}`}>{formatClp(x.pending)}</td>
                  <td className={td}><StatusChip status={x.status} /></td>
                  {canWrite && (
                    <td className={`${td} text-right`}>
                      {x.pending > 0 && (
                        <button onClick={() => onAction({ kind: 'movement', contributionId: x.id })} className={buttonGhost}>Registrar pago</button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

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
                      <Receipts groupId={groupId} movement={x} canUpload={canWrite && !voided} onChange={onChange} />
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

function Receipts({ groupId, movement, canUpload, onChange }: { groupId: string; movement: Movement; canUpload: boolean; onChange: () => void }) {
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
      {canUpload && (
        <label className={`${buttonGhost} cursor-pointer`}>
          {busy ? 'Subiendo…' : movement.receipts.length ? '+ Otro' : 'Adjuntar'}
          <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" onChange={onFile} disabled={busy} />
        </label>
      )}
      {!canUpload && movement.receipts.length === 0 && <span className="text-label-sm font-normal text-on-surface-variant">Sin respaldo</span>}
      {error && <span className="text-label-sm text-error">{error}</span>}
    </div>
  );
}
