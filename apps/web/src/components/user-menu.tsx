'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { buttonPrimary, buttonSecondary, Dialog, Field, inputClass, Notice } from '@/components/ui';

interface Me {
  id: string;
  email: string;
  name: string | null;
}

function initials(me: Me) {
  const base = me.name?.trim() || me.email.split('@')[0];
  const parts = base.split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

/** Usuario conectado en la cabecera, con su correo y la opción de cerrar sesión. */
export function UserMenu() {
  const [me, setMe] = useState<Me | null>(null);
  const [platformAdmin, setPlatformAdmin] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    api<Me>('/auth/me').then(setMe).catch(() => setMe(null));
    api<{ isPlatformAdmin: boolean }>('/me/course-creation').then((a) => setPlatformAdmin(a.isPlatformAdmin)).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  async function logout() {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    router.replace('/login');
  }

  if (!me) return null;
  const display = me.name?.trim() || me.email;
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-full pl-1 pr-3 py-1 border border-outline-variant/60 bg-surface-container-lowest hover:bg-surface-container-low transition-colors duration-[120ms]"
      >
        <span aria-hidden className="h-8 w-8 rounded-full bg-primary text-on-primary flex items-center justify-center text-label-sm">
          {initials(me)}
        </span>
        <span className="hidden sm:block max-w-40 truncate text-label-lg text-on-surface">{display}</span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 mt-2 w-64 rounded-lg border border-outline-variant/60 bg-surface-container-lowest shadow-card p-gutter-sm z-30 flex flex-col gap-1">
          <div className="px-2 py-1.5">
            {me.name && <p className="text-label-lg text-on-surface truncate">{me.name}</p>}
            <p className="text-label-sm font-normal text-on-surface-variant truncate">{me.email}</p>
          </div>
          <div className="border-t border-outline-variant/40" />
          <button role="menuitem" type="button" onClick={() => { setOpen(false); setEditing(true); }} className="text-left px-2 py-2 rounded-md text-body-md text-on-surface hover:bg-surface-container-low">
            Editar mi nombre
          </button>
          <Link role="menuitem" href="/ayuda" className="px-2 py-2 rounded-md text-body-md text-on-surface hover:bg-surface-container-low">Ayuda</Link>
          <a role="menuitem" href="/cursos" className="px-2 py-2 rounded-md text-body-md text-on-surface hover:bg-surface-container-low">Mis cursos</a>
          {platformAdmin && <Link role="menuitem" href="/plataforma" className="px-2 py-2 rounded-md text-body-md text-on-surface hover:bg-surface-container-low">Administrar Colectia</Link>}
          <button role="menuitem" type="button" onClick={logout} className="text-left px-2 py-2 rounded-md text-body-md text-error hover:bg-error-container/40">
            Cerrar sesión
          </button>
        </div>
      )}
      {editing && (
        <NameDialog
          me={me}
          onClose={() => setEditing(false)}
          onSaved={(next) => {
            setMe(next);
            setEditing(false);
          }}
        />
      )}
    </div>
  );
}

/** El nombre es de la cuenta: se ve igual en todos los cursos de la persona. */
function NameDialog({ me, onClose, onSaved }: { me: Me; onClose: () => void; onSaved: (me: Me) => void }) {
  const [name, setName] = useState(me.name ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSaved(await api<Me>('/auth/me', { method: 'POST', body: JSON.stringify({ name }) }));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <Dialog title="Editar mi nombre" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-gutter-md">
        <Field label="Nombre y apellido" hint="Así te verán en todos tus cursos.">
          <input required minLength={2} maxLength={80} autoFocus value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </Field>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-gutter-sm">
          <button type="button" onClick={onClose} className={buttonSecondary}>Cancelar</button>
          <button disabled={busy} className={buttonPrimary}>{busy ? 'Guardando…' : 'Guardar'}</button>
        </div>
      </form>
    </Dialog>
  );
}
