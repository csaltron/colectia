'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { LEGAL_DOCUMENTS, type LegalDocument } from '@colectia/domain';
import { AuthFrame } from '@/components/auth-frame';
import { LegalChecks } from '@/components/legal-checks';
import { buttonPrimary, Notice } from '@/components/ui';
import { DeleteAccountDialog } from '@/components/user-menu';
import { api, ApiError } from '@/lib/api';

interface Me {
  id: string;
  email: string;
  name: string | null;
  pendingLegal: { document: LegalDocument; renewal: boolean }[];
}

/** Solo rutas de esta misma web: evita que un enlace ajeno use esta página para redirigir. */
function safeReturn(path: string | null): string {
  if (!path) return '/cursos';
  const url = new URL(path, window.location.origin);
  return url.origin === window.location.origin ? url.pathname + url.search : '/cursos';
}

/** Primera entrada, o textos legales nuevos: la API no responde nada más hasta aceptarlos. */
function Authorization() {
  const router = useRouter();
  const volver = useSearchParams().get('volver');
  const [me, setMe] = useState<Me | null>(null);
  const [checked, setChecked] = useState<LegalDocument[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    api<Me>('/auth/me')
      .then((m) => (m.pendingLegal.length ? setMe(m) : window.location.replace(safeReturn(volver))))
      .catch((e: Error) => (e instanceof ApiError && e.status === 401 ? router.replace('/login') : setError(e.message)));
  }, [router, volver]);

  if (!me) return error ? <Notice tone="error">{error}</Notice> : <p className="text-body-md text-on-surface-variant text-center">Cargando…</p>;

  const documents = me.pendingLegal.map((p) => p.document);
  const renewal = me.pendingLegal.some((p) => p.renewal);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const accepted = Object.fromEntries(documents.map((d) => [d, LEGAL_DOCUMENTS[d].version]));
      await api('/auth/me/legal', { method: 'POST', body: JSON.stringify(accepted) });
      window.location.replace(safeReturn(volver));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  async function logout() {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    router.replace('/login');
  }

  return (
    <>
      <form onSubmit={submit} className="flex flex-col gap-gutter-md">
        <div className="flex flex-col gap-1">
          <h2 className="font-headline font-semibold text-title-md text-on-surface">{renewal ? 'Actualizamos nuestros textos legales' : 'Antes de empezar'}</h2>
          <p className="text-body-md text-on-surface-variant">
            {renewal ? 'Léelos y acéptalos para seguir usando Colectia' : 'Para usar Colectia necesitamos tu autorización'}. Entraste como {me.email}.
          </p>
        </div>
        <LegalChecks documents={documents} checked={checked} onChange={setChecked} />
        {error && <Notice tone="error">{error}</Notice>}
        <button disabled={busy || checked.length < documents.length} className={`${buttonPrimary} w-full`}>{busy ? 'Guardando…' : 'Aceptar y continuar'}</button>
      </form>
      <div className="border-t border-outline-variant/40 pt-gutter-md flex flex-col gap-gutter-sm text-body-md text-on-surface-variant">
        <p>
          Si no estás de acuerdo, puedes salir o eliminar tu cuenta. Si tienes dudas, escribe a{' '}
          <a href="mailto:contacto@colectia.cl" className="text-primary underline">contacto@colectia.cl</a>.
        </p>
        <div className="flex flex-wrap gap-gutter-md">
          <button type="button" onClick={logout} className="text-label-lg text-primary hover:underline">Cerrar sesión</button>
          <button type="button" onClick={() => setDeleting(true)} className="text-label-lg text-error hover:underline">Eliminar mi cuenta</button>
        </div>
      </div>
      {deleting && <DeleteAccountDialog me={me} onClose={() => setDeleting(false)} />}
    </>
  );
}

export default function AuthorizationPage() {
  return (
    <AuthFrame>
      <Suspense fallback={<p className="text-body-md text-on-surface-variant text-center">Cargando…</p>}>
        <Authorization />
      </Suspense>
    </AuthFrame>
  );
}
