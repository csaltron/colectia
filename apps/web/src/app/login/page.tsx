'use client';

import { useState } from 'react';
import { AuthSplit } from '@/components/auth-split';
import { buttonPrimary, buttonSecondary, inputClass, Notice } from '@/components/ui';
import { api } from '@/lib/api';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState('sending');
    try {
      await api('/auth/request', { method: 'POST', body: JSON.stringify({ email }) });
      setState('sent');
    } catch {
      setState('error');
    }
  }

  return (
    <AuthSplit>
      {state === 'sent' ? (
        <div className="bg-surface-container-lowest border border-outline-variant/60 rounded-lg p-gutter-lg shadow-card flex flex-col gap-gutter-md">
          <div aria-hidden className="h-12 w-12 rounded-full bg-secondary-container text-on-secondary-container flex items-center justify-center">
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 6h16v12H4z" />
              <path d="m4 7 8 6 8-6" />
            </svg>
          </div>
          <div className="flex flex-col gap-1">
            <h2 className="font-headline font-semibold text-title-md text-on-surface">Revisa tu correo</h2>
            <p className="text-body-md text-on-surface-variant">
              Enviamos un enlace a <span className="text-on-surface">{email}</span>. Vence en 15 minutos y sirve una sola vez. Si no llega, revisa la carpeta de spam.
            </p>
          </div>
          <button type="button" onClick={() => setState('idle')} className={buttonSecondary}>Usar otro correo</button>
        </div>
      ) : (
        <form onSubmit={submit} className="bg-surface-container-lowest border border-outline-variant/60 rounded-lg p-gutter-lg shadow-card flex flex-col gap-gutter-md">
          <label className="flex flex-col gap-1.5">
            <span className="text-label-sm text-on-surface">Correo electrónico</span>
            <input
              type="email"
              required
              autoFocus
              autoComplete="email"
              placeholder="tu.correo@ejemplo.cl"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputClass}
            />
          </label>
          <button disabled={state === 'sending'} className={`${buttonPrimary} w-full`}>
            {state === 'sending' ? 'Enviando…' : 'Enviar enlace de acceso'}
          </button>
          {state === 'error' && <Notice tone="error">No pudimos enviar el enlace. Intenta de nuevo.</Notice>}
          <p className="text-label-sm font-normal text-on-surface-variant">¿Te invitaron a un curso? Usa el correo en el que recibiste la invitación.</p>
        </form>
      )}
    </AuthSplit>
  );
}
