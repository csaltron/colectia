'use client';

import { useEffect, useState } from 'react';
import { CONTRIBUTION_PAYMENT_LABEL, formatClp, type MovementSort } from '@colectia/domain';
import { buttonGhost, buttonSecondary, Card, inputClass, Notice, rowAmount, rowMeta, rowTitle } from '@/components/ui';
import { api, API_URL, uploadFile } from '@/lib/api';

export interface Movement {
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
interface MovementPage {
  items: Movement[];
  page: number;
  pageSize: number;
  /** Movimientos que cumplen el filtro, en todas las páginas. */
  total: number;
  /** Sumas de todos los que cumplen el filtro, sin anulados. */
  totals: { income: number; expense: number };
  filters: {
    months: string[];
    categories: string[];
    activities: { id: string; name: string }[];
    families: { id: string; displayName: string }[];
  };
}

type MovementKind = 'all' | 'INCOME' | 'EXPENSE';
interface Filters {
  kind: MovementKind;
  /** "all", "30d" o un mes "AAAA-MM". */
  when: string;
  category: string;
  activity: string;
  family: string;
  sort: MovementSort;
}
const noFilters: Filters = { kind: 'all', when: 'all', category: '', activity: '', family: '', sort: 'date-desc' };

/** Fecha corta según el sistema de diseño: "14 may 2026". */
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace('.', '');

const th = 'px-gutter-md py-2.5 text-label-sm text-on-surface-variant text-left';
const td = 'px-gutter-md py-2.5 text-body-md';

const monthLabel = (ym: string) => {
  const [y, mo] = ym.split('-').map(Number);
  const t = new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString('es-CL', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return t.charAt(0).toUpperCase() + t.slice(1);
};

function queryOf(f: Filters, page: number, since: string): string {
  const q = new URLSearchParams({ page: String(page), sort: f.sort });
  if (f.kind !== 'all') q.set('type', f.kind);
  if (f.when === '30d') q.set('since', since);
  else if (f.when !== 'all') q.set('month', f.when);
  if (f.category) q.set('category', f.category);
  if (f.activity) q.set('activity', f.activity);
  if (f.family) q.set('family', f.family);
  return q.toString();
}

/**
 * Ingresos y egresos del período, de a una página. La API filtra, ordena y suma: los totales
 * del filtro consideran todos los movimientos que coinciden, no solo los visibles.
 */
export function MovementsCard({
  groupId,
  periodId,
  canWrite,
  version,
  onVoid,
  onChange,
}: {
  groupId: string;
  periodId: string;
  canWrite: boolean;
  /** Al cambiar, se vuelve a pedir la página actual. */
  version: number;
  onVoid: (movement: Movement) => void;
  onChange: () => void;
}) {
  const [view, setView] = useState({ f: noFilters, page: 1 });
  const [since] = useState(() => new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
  const [result, setResult] = useState<{ key: string; data: MovementPage | null; error: string | null }>({ key: '', data: null, error: null });
  const { f } = view;
  const path = `/groups/${groupId}/periods/${periodId}/movements?${queryOf(f, view.page, since)}`;
  const key = `${version} ${path}`;

  useEffect(() => {
    // Si el filtro cambia antes de que llegue la respuesta, la anterior se descarta.
    let current = true;
    api<MovementPage>(path)
      .then((data) => current && setResult({ key, data, error: null }))
      .catch((e: Error) => current && setResult((prev) => ({ key, data: prev.data, error: e.message })));
    return () => {
      current = false;
    };
  }, [path, key]);

  const { data, error } = result;
  const loading = result.key !== key;
  const setFilter = (patch: Partial<Filters>) => setView({ f: { ...f, ...patch }, page: 1 });
  const setPage = (page: number) => setView({ f, page });
  const hasAny = !!data && data.filters.months.length > 0;
  const filtered = f.kind !== 'all' || f.when !== 'all' || !!f.category || !!f.activity || !!f.family;
  const pages = data ? Math.ceil(data.total / data.pageSize) : 0;
  const cols = canWrite ? 6 : 5;

  return (
    <Card className="p-0! overflow-hidden">
      <header className="px-gutter-lg pt-gutter-lg pb-gutter-md">
        <h2 className="font-headline font-semibold text-title-md text-on-surface">Ingresos y egresos</h2>
        <p className="text-body-md text-on-surface-variant">Los movimientos anulados se conservan para mantener la trazabilidad.</p>
        {data && hasAny && <MovementFilters f={f} options={data.filters} onChange={setFilter} />}
      </header>
      {error && <div className="px-gutter-lg pb-gutter-md"><Notice tone="error">{error}</Notice></div>}
      <div className="relative overflow-x-auto">
        <table className={`stack-table w-full transition-opacity duration-[120ms] ${loading && data ? 'opacity-60' : ''}`} aria-busy={loading}>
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
            {!data && !error && (
              <tr><td colSpan={cols} className={`${td} text-on-surface-variant`}>Cargando…</td></tr>
            )}
            {data && data.total === 0 && (
              <tr>
                <td colSpan={cols} className={`${td} text-on-surface-variant`}>
                  {hasAny ? 'Ningún movimiento coincide con el filtro.' : 'Aún no hay movimientos en este período.'}
                </td>
              </tr>
            )}
            {data?.items.map((x) => {
              const voided = x.status === 'VOIDED';
              const color = voided ? 'text-on-surface-variant line-through' : x.type === 'INCOME' ? 'text-secondary' : 'text-error';
              return (
                <tr key={x.id} className={`border-b border-outline-variant/40 last:border-0 ${voided ? 'bg-surface-container-low/60' : ''}`}>
                  <td data-label="Fecha" className={`${td} order-1 md:order-none text-on-surface-variant whitespace-nowrap`}>{shortDate(x.occurredOn)}</td>
                  <td className={`${td} stack-title text-on-surface`}>
                    <span className={`${rowTitle} ${voided ? 'line-through text-on-surface-variant' : ''}`}>{x.description}</span>
                    {x.family && <span className={rowMeta}>{x.family.displayName}</span>}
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
                      <span className={`${x.family && !x.activity ? 'mt-1' : 'ml-2'} inline-block px-2 py-0.5 rounded-full bg-error-container text-on-error-container text-label-sm`}>
                        Anulado: {x.voidReason}
                      </span>
                    )}
                  </td>
                  <td data-label="Categoría" className={`${td} stack-title order-1 md:order-none text-on-surface-variant`}>{x.category?.name ?? CONTRIBUTION_PAYMENT_LABEL}</td>
                  <td className={`${td} stack-title order-2 md:order-none`}>
                    <Receipts groupId={groupId} movement={x} canUpload={canWrite && !voided} canSeeInformed={canWrite} onChange={onChange} />
                  </td>
                  <td className={`${td} stack-end text-right ${color}`}>
                    <span className={rowAmount}>{x.type === 'INCOME' ? '+' : '−'}{formatClp(x.amount)}</span>
                  </td>
                  {canWrite && (
                    <td className={`${td} stack-end order-2 md:order-none text-right`}>
                      {!voided && <button onClick={() => onVoid(x)} className={`${buttonGhost} text-error!`}>Anular</button>}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
          {data && data.total > 0 && filtered && (
            <tfoot className="border-t border-outline-variant/60 bg-surface-container-low">
              <tr>
                <td colSpan={cols} className={`${td} text-label-sm text-on-surface-variant`}>
                  {data.total === 1 ? '1 movimiento' : `${data.total} movimientos`} con este filtro · Ingresos{' '}
                  <span className="text-secondary tabular-nums">{formatClp(data.totals.income)}</span> · Egresos{' '}
                  <span className="text-error tabular-nums">{formatClp(data.totals.expense)}</span> · Neto{' '}
                  <span className="tabular-nums">{formatClp(data.totals.income - data.totals.expense)}</span>
                  <span className="font-normal"> (sin anulados)</span>
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {data && pages > 1 && (
        <nav aria-label="Páginas de movimientos" className="px-gutter-lg py-gutter-md border-t border-outline-variant/60 flex flex-wrap items-center justify-between gap-gutter-sm">
          <p className="text-label-sm font-normal text-on-surface-variant tabular-nums" aria-live="polite">
            {(data.page - 1) * data.pageSize + 1} a {Math.min(data.page * data.pageSize, data.total)} de {data.total} movimientos
          </p>
          <div className="flex items-center gap-gutter-sm">
            <button type="button" className={buttonSecondary} disabled={loading || data.page <= 1} onClick={() => setPage(data.page - 1)}>Anterior</button>
            <span className="text-label-sm text-on-surface-variant tabular-nums whitespace-nowrap">Página {data.page} de {pages}</span>
            <button type="button" className={buttonSecondary} disabled={loading || data.page >= pages} onClick={() => setPage(data.page + 1)}>Siguiente</button>
          </div>
        </nav>
      )}
    </Card>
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

/** Filtros rápidos de movimientos: período (mes o últimos 30 días), tipo, categoría, actividad, familia y orden. */
function MovementFilters({ f, options, onChange }: { f: Filters; options: MovementPage['filters']; onChange: (patch: Partial<Filters>) => void }) {
  const kinds: [MovementKind, string][] = [
    ['all', 'Todos'],
    ['INCOME', 'Ingresos'],
    ['EXPENSE', 'Egresos'],
  ];
  return (
    <div className="mt-gutter-md flex flex-col md:flex-row md:flex-wrap md:items-center gap-gutter-sm">
      <div role="group" aria-label="Filtrar por tipo" className="flex flex-wrap gap-1 p-1 rounded-full bg-surface-container-low border border-outline-variant/60 w-fit">
        {kinds.map(([k, label]) => (
          <button
            key={k}
            type="button"
            aria-pressed={f.kind === k}
            onClick={() => onChange({ kind: k })}
            className={`px-3 py-1.5 rounded-full text-label-sm transition-colors duration-[120ms] ${f.kind === k ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <select
        aria-label="Filtrar por fecha"
        value={f.when}
        onChange={(e) => onChange({ when: e.target.value })}
        className={`${inputClass} md:w-52`}
      >
        <option value="all">Todo el período</option>
        <option value="30d">Últimos 30 días</option>
        {options.months.map((ym) => (
          <option key={ym} value={ym}>{monthLabel(ym)}</option>
        ))}
      </select>
      <select aria-label="Filtrar por categoría" value={f.category} onChange={(e) => onChange({ category: e.target.value })} className={`${inputClass} md:w-52`}>
        <option value="">Todas las categorías</option>
        {options.categories.map((c) => (
          <option key={c} value={c}>{c}</option>
        ))}
      </select>
      {options.activities.length > 0 && (
        <select aria-label="Filtrar por actividad" value={f.activity} onChange={(e) => onChange({ activity: e.target.value })} className={`${inputClass} md:w-52`}>
          <option value="">Todas las actividades</option>
          <option value="any">Solo con actividad</option>
          {options.activities.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
      )}
      {options.families.length > 1 && (
        <select aria-label="Filtrar por familia" value={f.family} onChange={(e) => onChange({ family: e.target.value })} className={`${inputClass} md:w-52`}>
          <option value="">Todas las familias</option>
          {options.families.map((x) => (
            <option key={x.id} value={x.id}>{x.displayName}</option>
          ))}
        </select>
      )}
      <select aria-label="Ordenar" value={f.sort} onChange={(e) => onChange({ sort: e.target.value as MovementSort })} className={`${inputClass} md:w-52`}>
        <option value="date-desc">Más recientes</option>
        <option value="date-asc">Más antiguos</option>
        <option value="amount-desc">Monto mayor a menor</option>
        <option value="amount-asc">Monto menor a mayor</option>
      </select>
    </div>
  );
}
