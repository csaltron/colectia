'use client';

import { useState } from 'react';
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

  if (state === 'sent') {
    return <p>Revisa tu correo: te enviamos un enlace para ingresar. Vence en 15 minutos.</p>;
  }

  return (
    <form onSubmit={submit} className="max-w-sm space-y-3">
      <h1 className="text-xl font-semibold">Ingresar</h1>
      <label className="block text-sm">
        Correo electrónico
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mt-1 w-full rounded border px-3 py-2"
        />
      </label>
      <button disabled={state === 'sending'} className="rounded bg-slate-900 px-4 py-2 text-white disabled:opacity-50">
        Enviar enlace
      </button>
      {state === 'error' && <p className="text-sm text-red-600">No pudimos enviar el enlace. Intenta de nuevo.</p>}
    </form>
  );
}
