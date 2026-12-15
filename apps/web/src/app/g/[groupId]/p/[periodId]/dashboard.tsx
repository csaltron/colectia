'use client';

import { useEffect, useState } from 'react';
import { formatClp, type ContributionStatus } from '@colectia/domain';
import { AppShell, type ShellContext } from '@/components/app-shell';
import { Card, Notice, StatusChip } from '@/components/ui';
import { api } from '@/lib/api';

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
}
interface GroupItem {
  id: string;
  name: string;
  school: string;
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
  const [data, setData] = useState<{ s: Summary; c: Contribution[]; m: Movement[]; g?: GroupItem } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const base = `/groups/${groupId}/periods/${periodId}`;
    Promise.all([
      api<Summary>(`${base}/summary`),
      api<Contribution[]>(`${base}/contributions`),
      api<Movement[]>(`${base}/movements`),
      api<GroupItem[]>('/me/groups'),
    ])
      .then(([s, c, m, gs]) => setData({ s, c, m, g: gs.find((x) => x.id === groupId) }))
      .catch((e: Error) => setError(e.message));
  }, [groupId, periodId]);

  const context: ShellContext | undefined = data ? { groupName: data.g?.name, schoolName: data.g?.school, year: data.s.period.year } : undefined;

  return (
    <AppShell title="Resumen financiero" context={context}>
      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <p className="text-body-md text-on-surface-variant">Cargando…</p>}
      {data && <Content {...data} />}
    </AppShell>
  );
}

function Content({ s, c, m }: { s: Summary; c: Contribution[]; m: Movement[] }) {
  const rate = s.collection.collectionRate;
  return (
    <>
      {s.period.status === 'CLOSED' && <Notice>Este período está cerrado. Puedes consultarlo, pero no modificarlo.</Notice>}

      <section aria-label="Indicadores financieros" className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
        <Kpi label="Saldo disponible">
          <div>
            <p className="font-headline text-display-lg text-on-surface tabular-nums">{formatClp(s.balance)}</p>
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
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-surface-container-low border-y border-outline-variant/60">
              <tr>
                <th className={th}>Familia</th>
                <th className={th}>Concepto</th>
                <th className={th}>Vence</th>
                <th className={`${th} text-right`}>Monto</th>
                <th className={`${th} text-right`}>Por pagar</th>
                <th className={th}>Estado</th>
              </tr>
            </thead>
            <tbody>
              {c.length === 0 && (
                <tr><td colSpan={6} className={`${td} text-on-surface-variant`}>Aún no hay aportes en este período.</td></tr>
              )}
              {c.map((x) => (
                <tr key={x.id} className="border-b border-outline-variant/40 last:border-0 hover:bg-surface-container-low/60">
                  <td className={`${td} text-on-surface`}>{x.family.displayName}</td>
                  <td className={`${td} text-on-surface`}>{x.concept}</td>
                  <td className={`${td} text-on-surface-variant`}>{shortDate(x.dueDate)}</td>
                  <td className={`${td} text-right tabular-nums`}>{formatClp(x.expectedAmount)}</td>
                  <td className={`${td} text-right tabular-nums ${x.pending > 0 ? 'text-warning' : 'text-on-surface-variant'}`}>{formatClp(x.pending)}</td>
                  <td className={td}><StatusChip status={x.status} /></td>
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
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-surface-container-low border-y border-outline-variant/60">
              <tr>
                <th className={th}>Fecha</th>
                <th className={th}>Descripción</th>
                <th className={th}>Categoría</th>
                <th className={`${th} text-right`}>Monto</th>
              </tr>
            </thead>
            <tbody>
              {m.length === 0 && (
                <tr><td colSpan={4} className={`${td} text-on-surface-variant`}>Aún no hay movimientos en este período.</td></tr>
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
                    <td className={`${td} text-right tabular-nums whitespace-nowrap ${color}`}>
                      {x.type === 'INCOME' ? '+' : '−'}{formatClp(x.amount)}
                    </td>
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
