'use client';

import { useState } from 'react';
import { ANNUAL_PRICE_CLP, formatClp, type PlanRequestInput } from '@colectia/domain';
import { buttonPrimary, buttonSecondary, Dialog, Field, inputClass, Notice } from '@/components/ui';
import { api } from '@/lib/api';

export interface OwnRequest {
  id: string;
  kind: 'MORE_COURSES' | 'PAID_PLAN';
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  groupId: string | null;
  createdAt: string;
}

/** Pedir a Colectia crear otro curso, o el plan de pago de uno (`course`). La respuesta llega por correo. */
export function PlanRequestDialog({ course, onClose, onSent }: { course?: { id: string; name: string }; onClose: () => void; onSent: (r: OwnRequest) => void }) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const input: PlanRequestInput = course ? { kind: 'PAID_PLAN', groupId: course.id, message: message || undefined } : { kind: 'MORE_COURSES', message };
    try {
      onSent(await api<OwnRequest>('/me/plan-requests', { method: 'POST', body: JSON.stringify(input) }));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Dialog title={course ? 'Contratar el plan de pago' : 'Pedir acceso para crear un curso'} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-gutter-md">
        <p className="text-body-md text-on-surface">
          {course
            ? `${formatClp(ANNUAL_PRICE_CLP)} al año por ${course.name}, con IVA incluido. Se paga por transferencia: te escribiremos a tu correo con los pasos. Enviar esta solicitud no te compromete a pagar.`
            : 'El equipo de Colectia revisa tu solicitud y te responde por correo.'}
        </p>
        <Field label={course ? 'Mensaje (opcional)' : 'Cuéntanos qué curso es y tu cargo en la directiva'} hint="No incluyas nombres de estudiantes.">
          <textarea
            required={!course}
            minLength={course ? undefined : 10}
            maxLength={400}
            rows={3}
            autoFocus
            placeholder={course ? undefined : 'Soy tesorera del 4° Básico B, Colegio Los Robles'}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className={inputClass}
          />
        </Field>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-gutter-sm">
          <button type="button" onClick={onClose} className={buttonSecondary}>Cancelar</button>
          <button disabled={busy} className={buttonPrimary}>{busy ? 'Enviando…' : 'Enviar solicitud'}</button>
        </div>
      </form>
    </Dialog>
  );
}
