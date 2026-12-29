'use client';

import { useCallback, useEffect, useState } from 'react';
import { PlanRequestKindLabel, type PlanRequestKind, type PlanRequestStatus } from '@colectia/domain';
import { AppShell } from '@/components/app-shell';
import { buttonPrimary, buttonSecondary, Card, Notice, rowMeta, rowTitle } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { Badge, Chip, fecha, persona, platformContext } from '../shared';

interface PlanRequest {
  id: string;
  kind: PlanRequestKind;
  message: string | null;
  status: PlanRequestStatus;
  createdAt: string;
  reviewedAt: string | null;
  group: { id: string; name: string; school: string; trialEndsAt: string } | null;
  user: { email: string; name: string | null };
}

/** Lo que las personas piden a Colectia: crear otro curso o contratar el plan de pago. */
export default function PlataformaSolicitudesPage() {
  const [requests, setRequests] = useState<PlanRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showReviewed, setShowReviewed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    api<PlanRequest[]>('/platform/plan-requests')
      .then(setRequests)
      .catch((e) => setError(e instanceof ApiError && e.status === 403 ? 'Esta sección es solo para la administración de Colectia.' : (e as Error).message));
  }, []);
  useEffect(load, [load]);

  async function review(r: PlanRequest, decision: 'APPROVE' | 'REJECT') {
    if (decision === 'REJECT' && !window.confirm(`¿Rechazar la solicitud de ${r.user.email}? Le avisaremos por correo.`)) return;
    setBusy(r.id);
    setError(null);
    setNotice(null);
    try {
      const { emailSent } = await api<{ emailSent: boolean | null }>(`/platform/plan-requests/${r.id}/review`, { method: 'POST', body: JSON.stringify({ decision }) });
      const done = r.kind === 'PAID_PLAN' ? 'Solicitud marcada como atendida.' : decision === 'APPROVE' ? `${r.user.email} ya puede crear un curso más.` : 'Solicitud rechazada.';
      setNotice(emailSent === false ? `${done} El correo de aviso no salió: escríbele tú a ${r.user.email}.` : emailSent ? `${done} Le avisamos por correo.` : done);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
      load();
    }
  }

  const pending = requests?.filter((r) => r.status === 'PENDING') ?? [];
  const reviewed = requests?.filter((r) => r.status !== 'PENDING') ?? [];
  const shown = showReviewed ? reviewed : pending;

  return (
    <AppShell title="Solicitudes" context={platformContext('solicitudes')}>
      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice>{notice}</Notice>}
      {!requests && !error && <p className="text-body-md text-on-surface-variant">Cargando…</p>}
      {requests && (
        <>
          <p className="text-body-md text-on-surface-variant">Colectia no comprueba el cargo de quien escribe. Si tienes dudas, contáctalo antes de responder.</p>
          <div className="flex flex-wrap gap-gutter-sm">
            <Chip active={!showReviewed} onClick={() => setShowReviewed(false)}>Por revisar · {pending.length}</Chip>
            <Chip active={showReviewed} onClick={() => setShowReviewed(true)}>Respondidas · {reviewed.length}</Chip>
          </div>
          <Card className="p-0! overflow-hidden">
            {shown.length === 0 ? (
              <p className="p-gutter-md text-body-md text-on-surface-variant">{showReviewed ? 'Aún no respondes ninguna.' : 'No hay solicitudes por revisar.'}</p>
            ) : (
              <ul className="divide-y divide-outline-variant/40">
                {shown.map((r) => (
                  <li key={r.id} className="p-gutter-md flex flex-col md:flex-row md:items-center justify-between gap-gutter-md">
                    <div className="min-w-0 flex flex-col gap-1">
                      <p className={`${rowTitle} text-on-surface`}>{persona(r.user)}</p>
                      {r.user.name && <span className={rowMeta}>{r.user.email}</span>}
                      <p className="text-body-md text-on-surface">
                        {PlanRequestKindLabel[r.kind]}
                        {r.group && `: ${r.group.name}, ${r.group.school}`}
                      </p>
                      {r.message && <p className="text-body-md text-on-surface-variant whitespace-pre-line break-words">«{r.message}»</p>}
                      <span className={rowMeta}>
                        Enviada el {fecha(r.createdAt)}
                        {r.group && ` · su prueba termina el ${fecha(r.group.trialEndsAt)}`}
                      </span>
                    </div>
                    {r.status === 'PENDING' ? (
                      <div className="flex gap-gutter-sm shrink-0">
                        {r.kind === 'PAID_PLAN' ? (
                          <>
                            <a href={`mailto:${r.user.email}`} className={buttonSecondary}>Escribirle</a>
                            <button type="button" disabled={busy === r.id} onClick={() => review(r, 'APPROVE')} className={buttonPrimary}>Marcar atendida</button>
                          </>
                        ) : (
                          <>
                            <button type="button" disabled={busy === r.id} onClick={() => review(r, 'REJECT')} className={buttonSecondary}>Rechazar</button>
                            <button type="button" disabled={busy === r.id} onClick={() => review(r, 'APPROVE')} className={buttonPrimary}>Aprobar</button>
                          </>
                        )}
                      </div>
                    ) : (
                      <span className="shrink-0">
                        <Badge tone={r.status === 'REJECTED' ? 'error' : 'neutral'}>
                          {r.status === 'REJECTED' ? 'Rechazada' : r.kind === 'PAID_PLAN' ? 'Atendida' : 'Aprobada'}
                          {r.reviewedAt && ` el ${fecha(r.reviewedAt)}`}
                        </Badge>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </AppShell>
  );
}
