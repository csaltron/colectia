'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { can, formatClp, Permission, SurplusDestinationLabel, type Role, type SurplusDestination } from '@colectia/domain';
import { AppShell } from '@/components/app-shell';
import { groupLinks } from '@/components/nav';
import { buttonSecondary, Card, Notice } from '@/components/ui';
import { api } from '@/lib/api';
import { CloseDialog, ReportForm } from '../forms';

interface Summary {
  period: { year: number; status: string };
  openingBalance: number;
  totalIncome: number;
  totalExpense: number;
  balance: number;
}
interface GroupItem {
  id: string;
  name: string;
  school: string;
  roles: Role[];
}
interface Closure {
  finalBalance?: number;
  notes?: string | null;
  createdAt?: string;
  allocations?: { id: string; destination: SurplusDestination; amount: number; note: string | null }[];
}

function Figure({ label, value, tone = 'text-on-surface' }: { label: string; value: string; tone?: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-label-sm text-on-surface-variant">{label}</span>
      <span className={`font-headline font-semibold text-headline-md tabular-nums ${tone}`}>{value}</span>
    </div>
  );
}

/**
 * Rendición de cuentas: el estado del período, la descarga del informe y, al final,
 * el cierre del período (acción irreversible y anual, por eso vive aquí y no en la barra superior).
 */
export function Report({ groupId, periodId }: { groupId: string; periodId: string }) {
  const [data, setData] = useState<{ s: Summary; g?: GroupItem; closure: Closure } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const router = useRouter();

  const load = useCallback(() => {
    const base = `/groups/${groupId}/periods/${periodId}`;
    Promise.all([api<Summary>(`${base}/summary`), api<GroupItem[]>('/me/groups'), api<Closure>(`${base}/closure`)])
      .then(([s, gs, closure]) => setData({ s, g: gs.find((g) => g.id === groupId), closure }))
      .catch((e: Error) => setError(e.message));
  }, [groupId, periodId]);
  useEffect(load, [load]);

  const closed = data?.s.period.status === 'CLOSED';
  const canClose = !!data && !closed && can(data.g?.roles ?? [], Permission.PERIOD_MANAGE);

  return (
    <AppShell
      title="Rendición"
      context={
        data?.g
          ? { groupId, periodId, groupName: data.g.name, schoolName: data.g.school, year: data.s.period.year, links: groupLinks(groupId, periodId, data.g.roles, 'rendicion') }
          : undefined
      }
    >
      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <p className="text-body-md text-on-surface-variant">Cargando…</p>}
      {data && (
        <>
          <Card className="flex flex-col gap-gutter-md">
            <div>
              <h2 className="font-headline font-semibold text-title-md text-on-surface">Estado del período {data.s.period.year}</h2>
              <p className="text-body-md text-on-surface-variant">{closed ? 'Período cerrado.' : 'Período abierto. Las cifras cambian a medida que se registran movimientos.'}</p>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-gutter-md">
              <Figure label="Saldo inicial" value={formatClp(data.s.openingBalance)} />
              <Figure label="Ingresos" value={`${data.s.totalIncome > 0 ? '+' : ''}${formatClp(data.s.totalIncome)}`} tone="text-secondary" />
              <Figure label="Egresos" value={`${data.s.totalExpense > 0 ? '−' : ''}${formatClp(data.s.totalExpense)}`} tone="text-error" />
              <Figure label={closed ? 'Saldo final' : 'Saldo actual'} value={formatClp(closed ? (data.closure.finalBalance ?? data.s.balance) : data.s.balance)} tone={data.s.balance < 0 ? 'text-error' : 'text-on-surface'} />
            </div>
          </Card>

          <Card className="flex flex-col gap-gutter-md">
            <h2 className="font-headline font-semibold text-title-md text-on-surface">Descargar rendición de cuentas</h2>
            <ReportForm groupId={groupId} periodId={periodId} year={data.s.period.year} />
          </Card>

          {closed && (
            <Card className="flex flex-col gap-gutter-sm">
              <h2 className="font-headline font-semibold text-title-md text-on-surface">Cierre del período</h2>
              {data.closure.allocations && data.closure.allocations.length > 0 ? (
                <ul className="flex flex-wrap gap-gutter-sm">
                  {data.closure.allocations.map((a) => (
                    <li key={a.id} className="px-3 py-1 rounded-full bg-secondary-container text-on-secondary-container text-label-sm tabular-nums">
                      {SurplusDestinationLabel[a.destination]}: {formatClp(a.amount)}
                      {a.note ? ` (${a.note})` : ''}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-body-md text-on-surface-variant">Sin distribución de excedentes registrada.</p>
              )}
              {data.closure.notes && <p className="text-body-md text-on-surface-variant">{data.closure.notes}</p>}
            </Card>
          )}

          {can(data.g?.roles ?? [], Permission.AUDIT_READ) && (
            <p className="text-body-md text-on-surface-variant">
              ¿Quién registró o anuló algo? Revisa la{' '}
              <Link href={`/g/${groupId}/bitacora`} className="text-primary underline underline-offset-2">bitácora del curso</Link>.
            </p>
          )}

          {canClose && (
            <Card className="flex flex-col md:flex-row md:items-center md:justify-between gap-gutter-md border-error! border-2!">
              <div className="flex flex-col gap-1">
                <span className="text-label-sm text-error uppercase tracking-wide">Zona de peligro</span>
                <h2 className="font-headline font-semibold text-title-md text-on-surface">Cerrar período {data.s.period.year}</h2>
                <p className="text-body-md text-on-surface-variant">
                  Último paso del año. Define el destino del saldo y deja el período en modo lectura. No se puede deshacer, así que descarga y revisa la rendición antes.
                </p>
              </div>
              <button type="button" onClick={() => setClosing(true)} className={`${buttonSecondary} text-error! shrink-0`}>
                Cerrar período…
              </button>
            </Card>
          )}

          {closing && (
            <CloseDialog
              groupId={groupId}
              periodId={periodId}
              year={data.s.period.year}
              balance={data.s.balance}
              onClose={() => setClosing(false)}
              onSaved={(next) => {
                setClosing(false);
                load();
                if (next && window.confirm('Período cerrado. ¿Ir al período siguiente, que recibió el traspaso?')) router.push(`/g/${groupId}/p/${next}`);
              }}
            />
          )}
        </>
      )}
    </AppShell>
  );
}
