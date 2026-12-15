'use client';

import { useEffect, useState } from 'react';
import { ContributionStatusLabel, formatClp, type ContributionStatus } from '@colectia/domain';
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

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border bg-white p-3">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="text-lg font-semibold">{value}</div>
    </div>
  );
}

const date = (iso: string) => new Date(iso).toLocaleDateString('es-CL', { timeZone: 'UTC' });

export function Dashboard({ groupId, periodId }: { groupId: string; periodId: string }) {
  const [data, setData] = useState<{ s: Summary; c: Contribution[]; m: Movement[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const base = `/groups/${groupId}/periods/${periodId}`;
    Promise.all([api<Summary>(`${base}/summary`), api<Contribution[]>(`${base}/contributions`), api<Movement[]>(`${base}/movements`)])
      .then(([s, c, m]) => setData({ s, c, m }))
      .catch((e: Error) => setError(e.message));
  }, [groupId, periodId]);

  if (error) return <p className="text-red-600">{error}</p>;
  if (!data) return <p>Cargando…</p>;
  const { s, c, m } = data;

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold">Período {s.period.year}</h1>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Saldo disponible" value={formatClp(s.balance)} />
        <Stat label="Fondo inicial" value={formatClp(s.openingBalance)} />
        <Stat label="Total recaudado" value={formatClp(s.totalIncome)} />
        <Stat label="Total gastado" value={formatClp(s.totalExpense)} />
        <Stat label="Aportes pendientes" value={formatClp(s.collection.pending)} />
        <Stat label="Recaudación" value={`${s.collection.collectionRate.toLocaleString('es-CL')} %`} />
      </section>

      <section>
        <h2 className="mb-2 font-semibold">Aportes</h2>
        <table className="w-full bg-white text-sm">
          <thead className="text-left text-slate-500">
            <tr><th className="p-2">Familia</th><th>Concepto</th><th>Vence</th><th>Monto</th><th>Pendiente</th><th>Estado</th></tr>
          </thead>
          <tbody>
            {c.map((x) => (
              <tr key={x.id} className="border-t">
                <td className="p-2">{x.family.displayName}</td>
                <td>{x.concept}</td>
                <td>{date(x.dueDate)}</td>
                <td>{formatClp(x.expectedAmount)}</td>
                <td>{formatClp(x.pending)}</td>
                <td>{ContributionStatusLabel[x.status]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h2 className="mb-2 font-semibold">Movimientos</h2>
        <table className="w-full bg-white text-sm">
          <thead className="text-left text-slate-500">
            <tr><th className="p-2">Fecha</th><th>Descripción</th><th>Categoría</th><th className="text-right">Monto</th></tr>
          </thead>
          <tbody>
            {m.map((x) => (
              <tr key={x.id} className={`border-t ${x.status === 'VOIDED' ? 'text-slate-400 line-through' : ''}`}>
                <td className="p-2">{date(x.occurredOn)}</td>
                <td>
                  {x.description}
                  {x.status === 'VOIDED' && <span className="ml-2 no-underline">(anulado: {x.voidReason})</span>}
                </td>
                <td>{x.category?.name ?? 'Aporte'}</td>
                <td className="pr-2 text-right">{x.type === 'EXPENSE' ? '−' : ''}{formatClp(x.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
