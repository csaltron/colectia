'use client';

import { useEffect, useState } from 'react';
import { formatClp, PaymentReportStatusLabel, type PaymentReportStatus } from '@colectia/domain';
import { buttonGhost, buttonPrimary, buttonSecondary, Card, Dialog, Field, inputClass, Notice, parseClpInput, rowMeta, rowTitle } from '@/components/ui';
import { api, API_URL, postForm } from '@/lib/api';

export interface PaymentReport {
  id: string;
  contributionId: string;
  familyId: string;
  amount: number;
  paidOn: string;
  note: string | null;
  fileName: string;
  purgedAt: string | null;
  status: PaymentReportStatus;
  rejectReason: string | null;
  createdAt: string;
  concept: string;
  contributionPending: number;
  family: { displayName: string };
}

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace('.', '');

const statusStyle: Record<PaymentReportStatus, string> = {
  PENDING: 'bg-warning-container text-on-warning-container',
  APPROVED: 'bg-secondary-container text-on-secondary-container',
  REJECTED: 'bg-error-container text-on-error-container',
};

/** El apoderado informa que pagó una cuota y adjunta el comprobante. */
export function ReportPaymentDialog({
  groupId,
  year,
  contribution,
  onClose,
  onSaved,
}: {
  groupId: string;
  year: number;
  contribution: { id: string; concept: string; pending: number };
  onClose: () => void;
  onSaved: () => void;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [amount, setAmount] = useState(String(contribution.pending));
  const [paidOn, setPaidOn] = useState(today.startsWith(`${year}-`) ? today : `${year}-03-01`);
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return setError('Adjunta el comprobante.');
    setBusy(true);
    setError(null);
    const body = new FormData();
    body.append('contributionId', contribution.id);
    body.append('amount', String(parseClpInput(amount)));
    body.append('paidOn', paidOn);
    if (note.trim()) body.append('note', note.trim());
    body.append('file', file);
    try {
      await postForm(`/groups/${groupId}/payment-reports`, body);
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="Informar pago" onClose={onClose}>
      <p className="text-body-md text-on-surface-variant">
        {contribution.concept} · pendiente {formatClp(contribution.pending)}. Tesorería revisará el comprobante y, si está correcto, registrará el pago.
      </p>
      <form onSubmit={submit} className="flex flex-col gap-gutter-md">
        <div className="grid grid-cols-2 gap-gutter-md">
          <Field label="Monto pagado (CLP)">
            <input required inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inputClass} tabular-nums`} />
          </Field>
          <Field label="Fecha del pago">
            <input required type="date" min={`${year}-01-01`} max={`${year}-12-31`} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className={inputClass} />
          </Field>
        </div>
        <Field label="Comprobante" hint="PDF, JPG, PNG o WEBP, hasta 10 MB. Solo lo ven tesorería y tu familia.">
          <input required type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className={inputClass} />
        </Field>
        <Field label="Comentario (opcional)">
          <input maxLength={300} placeholder="Transferencia desde cuenta RUT" value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
        </Field>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-gutter-sm">
          <button type="button" onClick={onClose} className={buttonSecondary}>Cancelar</button>
          <button disabled={busy} className={buttonPrimary}>{busy ? 'Enviando…' : 'Informar pago'}</button>
        </div>
      </form>
    </Dialog>
  );
}

/** Pagos informados: tesorería los aprueba o rechaza; el apoderado ve el estado de los suyos. */
export function PaymentReportsCard({
  groupId,
  reports,
  canReview,
  onChange,
}: {
  groupId: string;
  reports: PaymentReport[];
  canReview: boolean;
  onChange: () => void;
}) {
  const [rejecting, setRejecting] = useState<PaymentReport | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const pending = reports.filter((r) => r.status === 'PENDING');
  const visible = showAll || !canReview ? reports : pending;
  if (reports.length === 0) return null;

  async function approve(r: PaymentReport) {
    setBusy(r.id);
    setError(null);
    try {
      await api(`/groups/${groupId}/payment-reports/${r.id}/review`, { method: 'POST', body: JSON.stringify({ decision: 'APPROVE' }) });
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="flex flex-col gap-gutter-md">
      <header className="flex flex-wrap items-start justify-between gap-gutter-sm">
        <div>
          <h2 className="font-headline font-semibold text-title-md text-on-surface">
            Pagos informados{canReview && pending.length > 0 ? ` por revisar (${pending.length})` : ''}
          </h2>
          <p className="text-body-md text-on-surface-variant">
            {canReview ? 'Revisa el comprobante contra la cartola. Al aprobar se registra el pago.' : 'Pagos que informaste con su comprobante.'}
          </p>
        </div>
        {canReview && reports.length > pending.length && (
          <button onClick={() => setShowAll((v) => !v)} className={buttonGhost}>{showAll ? 'Solo por revisar' : 'Ver historial'}</button>
        )}
      </header>
      {error && <Notice tone="error">{error}</Notice>}
      {visible.length === 0 && <p className="text-body-md text-on-surface-variant">No hay pagos por revisar.</p>}
      <ul className="divide-y divide-outline-variant/40">
        {visible.map((r) => (
          <li key={r.id} className="py-2.5 flex flex-wrap items-center justify-between gap-gutter-sm">
            <div className="flex flex-col">
              <span className={`${rowTitle} text-on-surface`}>{canReview ? r.family.displayName : r.concept}</span>
              <span className="text-body-md text-on-surface">
                {canReview && `${r.concept} · `}
                <span className="font-semibold tabular-nums">{formatClp(r.amount)}</span>
              </span>
              <span className={rowMeta}>
                Pagado el {shortDate(r.paidOn)}
                {r.note ? ` · ${r.note}` : ''}
                {r.status === 'REJECTED' && r.rejectReason ? ` · Motivo: ${r.rejectReason}` : ''}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {r.purgedAt ? (
                <span className="px-2.5 text-label-sm font-normal text-on-surface-variant">Comprobante eliminado</span>
              ) : (
                <a href={`${API_URL}/groups/${groupId}/payment-reports/${r.id}/file`} target="_blank" rel="noreferrer" className={buttonGhost}>Comprobante</a>
              )}
              {canReview && r.status === 'PENDING' ? (
                <>
                  <button disabled={busy === r.id} onClick={() => approve(r)} className={buttonGhost}>{busy === r.id ? 'Aprobando…' : 'Aprobar'}</button>
                  <button onClick={() => setRejecting(r)} className={`${buttonGhost} text-error!`}>Rechazar</button>
                </>
              ) : (
                <span className={`inline-block px-2.5 py-0.5 rounded-full text-label-sm ${statusStyle[r.status]}`}>{PaymentReportStatusLabel[r.status]}</span>
              )}
            </div>
          </li>
        ))}
      </ul>
      {rejecting && (
        <RejectDialog
          groupId={groupId}
          report={rejecting}
          onClose={() => setRejecting(null)}
          onSaved={() => {
            setRejecting(null);
            onChange();
          }}
        />
      )}
    </Card>
  );
}

function RejectDialog({ groupId, report, onClose, onSaved }: { groupId: string; report: PaymentReport; onClose: () => void; onSaved: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/groups/${groupId}/payment-reports/${report.id}/review`, { method: 'POST', body: JSON.stringify({ decision: 'REJECT', reason }) });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="Rechazar pago informado" onClose={onClose}>
      <p className="text-body-md text-on-surface-variant">
        {report.family.displayName} · {report.concept} · {formatClp(report.amount)}. La familia recibirá el motivo por correo.
      </p>
      <form onSubmit={submit} className="flex flex-col gap-gutter-md">
        <Field label="Motivo">
          <input required minLength={5} maxLength={300} placeholder="El monto no aparece en la cartola" value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass} />
        </Field>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-gutter-sm">
          <button type="button" onClick={onClose} className={buttonSecondary}>Cancelar</button>
          <button disabled={busy} className={`${buttonPrimary} bg-error!`}>{busy ? 'Rechazando…' : 'Rechazar'}</button>
        </div>
      </form>
    </Dialog>
  );
}

/** Recordatorios por correo (ventana opcional): activación automática y envío manual. */
export function RemindersDialog({ groupId, periodId, onClose }: { groupId: string; periodId: string; onClose: () => void }) {
  const [settings, setSettings] = useState<{ enabled: boolean; lastSentAt: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);

  useEffect(() => {
    api<{ enabled: boolean; lastSentAt: string | null }>(`/groups/${groupId}/reminders`).then(setSettings).catch(() => setSettings(null));
  }, [groupId]);

  async function toggle() {
    if (!settings) return;
    setMsg(null);
    try {
      setSettings(await api(`/groups/${groupId}/reminders/settings`, { method: 'POST', body: JSON.stringify({ enabled: !settings.enabled }) }));
    } catch (e) {
      setMsg({ tone: 'error', text: (e as Error).message });
    }
  }

  async function sendNow() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ families: number; emails: number; skipped: number }>(`/groups/${groupId}/periods/${periodId}/reminders`, { method: 'POST' });
      const skipped = r.skipped ? ` ${r.skipped} familia(s) quedaron fuera: sin apoderado con correo o ya avisadas hoy.` : '';
      setMsg({ tone: 'info', text: r.families ? `Se envió recordatorio a ${r.families} familia(s) (${r.emails} correo(s)).${skipped}` : `No había familias por recordar.${skipped}` });
      setSettings((s) => (s && r.families ? { ...s, lastSentAt: new Date().toISOString() } : s));
    } catch (e) {
      setMsg({ tone: 'error', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="Recordatorios de cuotas" onClose={onClose}>
      <p className="text-body-md text-on-surface-variant">
        Envía un correo a cada familia con sus cuotas vencidas o que vencen en 3 días. Cada familia recibe como máximo uno por semana y solo ve su propia deuda.
      </p>
      {!settings ? (
        <p className="text-body-md text-on-surface-variant">Cargando…</p>
      ) : (
        <>
          <label className="flex items-start gap-2 text-body-md text-on-surface cursor-pointer">
            <input type="checkbox" checked={settings.enabled} onChange={toggle} className="mt-1 accent-primary" />
            <span>
              Enviar automáticamente
              <span className="block text-label-sm font-normal text-on-surface-variant">Una revisión diaria a las 10:00. Apagado por defecto.</span>
            </span>
          </label>
          {settings.lastSentAt && <p className="text-label-sm font-normal text-on-surface-variant">Último envío: {shortDate(settings.lastSentAt)}.</p>}
        </>
      )}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className="flex justify-end gap-gutter-sm">
        <button type="button" onClick={onClose} className={buttonSecondary}>Cerrar</button>
        <button disabled={busy || !settings} onClick={sendNow} className={buttonPrimary}>{busy ? 'Enviando…' : 'Enviar ahora'}</button>
      </div>
    </Dialog>
  );
}
