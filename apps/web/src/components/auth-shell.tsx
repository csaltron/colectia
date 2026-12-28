'use client';

import Link from 'next/link';
import { useState } from 'react';
import { LogoMark, Notice, buttonPrimary, buttonSecondary, inputClass } from './ui';
import { api } from '@/lib/api';

/** Marca arriba a la izquierda; `actions` va a la derecha (botones de registro/ingreso). */
export function AuthHeader({ actions }: { actions?: React.ReactNode }) {
  return (
    <header className="w-full max-w-7xl mx-auto px-gutter-lg py-gutter-md flex flex-wrap items-center justify-between gap-gutter-md">
      <Link href="/" className="inline-flex items-center gap-gutter-sm rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
        <LogoMark size="sm" />
        <span className="font-headline text-headline-md text-primary">Colectia</span>
      </Link>
      {actions && <div className="flex flex-wrap items-center gap-gutter-sm">{actions}</div>}
    </header>
  );
}

export function AuthFooter({ bordered = false }: { bordered?: boolean }) {
  return (
    <footer
      className={`w-full max-w-7xl mx-auto px-gutter-lg py-gutter-md flex flex-wrap items-center justify-center sm:justify-between gap-gutter-md ${bordered ? 'border-t border-outline-variant' : ''}`}
    >
      <span className="text-label-sm text-on-surface-variant">Colectia © 2026 · Transparencia para comunidades educativas</span>
      <nav aria-label="Documentos legales" className="flex flex-wrap gap-gutter-md">
        <Link href="/privacidad" className="text-label-sm text-on-surface-variant hover:text-primary">Política de privacidad</Link>
        <Link href="/terminos" className="text-label-sm text-on-surface-variant hover:text-primary">Términos de uso</Link>
      </nav>
    </footer>
  );
}

/** Informa; la aceptación se pide y se guarda después de entrar, en /autorizacion. */
export function LegalNote() {
  return (
    <p className="text-label-sm font-normal text-on-surface-variant text-pretty">
      La primera vez que entres te pediremos aceptar los{' '}
      <Link href="/terminos" className="text-primary hover:underline">Términos de uso</Link> y autorizar el tratamiento de tus datos según la{' '}
      <Link href="/privacidad" className="text-primary hover:underline">Política de privacidad</Link>.
    </p>
  );
}

type SendState = 'idle' | 'sending' | 'sent' | 'error';

/** Pide el enlace mágico. Con `withName` es el formulario de registro (guarda el nombre en la cuenta nueva). */
export function MagicLinkForm({ withName = false, submitLabel }: { withName?: boolean; submitLabel: string }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [state, setState] = useState<SendState>('idle');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState('sending');
    try {
      const body = withName ? { email, name: name.trim() } : { email };
      await api('/auth/request', { method: 'POST', body: JSON.stringify(body) });
      setState('sent');
    } catch {
      setState('error');
    }
  }

  if (state === 'sent') {
    return (
      <div className="flex flex-col gap-gutter-md" role="status">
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
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-gutter-md">
      {withName && (
        <label className="flex flex-col gap-1.5">
          <span className="text-label-sm text-on-surface">Nombre completo</span>
          <input
            type="text"
            required
            minLength={2}
            maxLength={120}
            autoComplete="name"
            placeholder="Ej. Camila Rojas"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputClass}
          />
        </label>
      )}
      <label className="flex flex-col gap-1.5">
        <span className="text-label-sm text-on-surface">Correo electrónico</span>
        <input
          type="email"
          required
          autoFocus={!withName}
          autoComplete="email"
          placeholder="nombre@correo.cl"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={inputClass}
        />
      </label>
      <button disabled={state === 'sending'} className={`${buttonPrimary} w-full py-3`}>
        {state === 'sending' ? 'Enviando…' : submitLabel}
      </button>
      {state === 'error' && <Notice tone="error">No pudimos enviar el enlace. Intenta de nuevo.</Notice>}
      <p className="text-label-sm font-normal text-on-surface-variant">
        Sin contraseñas: te enviamos un enlace de acceso a tu correo.
      </p>
    </form>
  );
}
