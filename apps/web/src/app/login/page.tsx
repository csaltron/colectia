'use client';

import { useState } from 'react';
import { AuthFrame } from '@/components/auth-frame';
import { buttonPrimary, inputClass, Notice } from '@/components/ui';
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
    <AuthFrame>
      {state === 'sent' ? (
        <Notice>
          Te enviamos un enlace a <strong>{email}</strong> para ingresar. Vence en 15 minutos y sirve una sola vez.
        </Notice>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-gutter-md">
          <p className="text-body-md text-on-surface-variant">
            Sin contraseñas: te enviamos un enlace de acceso a tu correo.
          </p>
          <label className="flex flex-col gap-1.5">
            <span className="text-label-sm text-on-surface">Correo electrónico</span>
            <input
              type="email"
              required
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
        </form>
      )}
    </AuthFrame>
  );
}
