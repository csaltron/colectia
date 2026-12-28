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

const itemClass =
  'flex items-center gap-3 text-left px-2 py-2 rounded-md text-body-md text-on-surface hover:bg-surface-container-low transition-colors duration-[120ms]';

function MenuIcon({ path }: { path: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-on-surface-variant" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={path} />
    </svg>
  );
}

/** Usuario conectado en la cabecera, con un menú al estilo LinkedIn: tarjeta de la cuenta, accesos y Cerrar sesión al final. */
export function UserMenu() {
  const [me, setMe] = useState<Me | null>(null);
  const [platformAdmin, setPlatformAdmin] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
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
        <div role="menu" className="absolute right-0 mt-2 w-72 rounded-xl border border-outline-variant/60 bg-surface-container-lowest shadow-card p-gutter-sm z-30 flex flex-col gap-gutter-sm">
          <div className="flex items-center gap-3 rounded-lg border border-outline-variant/60 px-3 py-3">
            <span aria-hidden className="h-11 w-11 shrink-0 rounded-full bg-primary text-on-primary flex items-center justify-center text-label-lg">
              {initials(me)}
            </span>
            <div className="min-w-0">
              {me.name && <p className="text-label-lg text-on-surface truncate">{me.name}</p>}
              <p className="text-label-sm font-normal text-on-surface-variant truncate">{me.email}</p>
            </div>
          </div>
          <a role="menuitem" href="/cursos" className="flex items-center justify-between rounded-lg border border-outline-variant/60 px-3 py-2.5 text-label-lg text-on-surface hover:bg-surface-container-low transition-colors duration-[120ms]">
            Mis cursos
            <MenuIcon path="m9 6 6 6-6 6" />
          </a>
          <div className="flex flex-col">
            <button role="menuitem" type="button" onClick={() => { setOpen(false); setEditing(true); }} className={itemClass}>
              <MenuIcon path="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-4-4L4 16v4ZM13.5 6.5l4 4" />
              Editar mi nombre
            </button>
            {platformAdmin && (
              <Link role="menuitem" href="/plataforma" onClick={() => setOpen(false)} className={itemClass}>
                <MenuIcon path="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6l-8-3Z" />
                Administrar Colectia
              </Link>
            )}
            <Link role="menuitem" href="/ayuda" onClick={() => setOpen(false)} className={itemClass}>
              <MenuIcon path="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4M12 17.5h.01" />
              Ayuda
            </Link>
            <button role="menuitem" type="button" onClick={() => { setOpen(false); setDeleting(true); }} className={itemClass}>
              <MenuIcon path="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
              Eliminar mi cuenta
            </button>
          </div>
          <div className="border-t border-outline-variant/40" />
          <button role="menuitem" type="button" onClick={logout} className="text-left px-2 py-1.5 rounded-md text-label-lg text-on-surface-variant hover:bg-surface-container-low hover:text-error">
            Cerrar sesión
          </button>
        </div>
      )}
      {deleting && <DeleteAccountDialog me={me} onClose={() => setDeleting(false)} />}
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

/** Irreversible: primero explica qué lo impide, si algo lo impide, y se confirma escribiendo el correo. */
export function DeleteAccountDialog({ me, onClose }: { me: Pick<Me, 'email'>; onClose: () => void }) {
  const [blockers, setBlockers] = useState<{ code: string; message: string }[] | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ blockers: { code: string; message: string }[] }>('/auth/me/deletion')
      .then((r) => setBlockers(r.blockers))
      .catch((e: Error) => setError(e.message));
  }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/auth/me/deletion', { method: 'POST', body: JSON.stringify({ confirmation: text }) });
      window.location.replace('/login');
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <Dialog title="Eliminar mi cuenta" onClose={onClose}>
      {!blockers && !error && <p className="text-body-md text-on-surface-variant">Cargando…</p>}
      {blockers && blockers.length > 0 && (
        <>
          <p className="text-body-md text-on-surface">Todavía no puedes eliminar tu cuenta:</p>
          <ul className="list-disc pl-5 flex flex-col gap-1 text-body-md text-on-surface-variant">
            {blockers.map((b) => (
              <li key={b.message}>{b.message}</li>
            ))}
          </ul>
        </>
      )}
      {blockers?.length === 0 && (
        <>
          <p className="text-body-md text-on-surface">Se elimina de todos tus cursos y no se puede deshacer.</p>
          <ul className="list-disc pl-5 flex flex-col gap-1 text-body-md text-on-surface-variant">
            <li>Se borran tu nombre y tu correo.</li>
            <li>Los comprobantes de pago que enviaste se conservan hasta que se cierre su período, porque respaldan la rendición. Ahí se borran.</li>
            <li>Los movimientos y montos del curso se conservan. En la bitácora figurarás como «Persona eliminada».</li>
            <li>El nombre de tu familia lo elimina el administrador del curso: pídeselo si también dejan el curso.</li>
          </ul>
        </>
      )}
      <Link href="/ayuda/eliminar-datos" onClick={onClose} className="text-body-md text-primary underline">Qué se elimina y qué se conserva</Link>
      {error && <Notice tone="error">{error}</Notice>}
      <form onSubmit={submit} className="flex flex-col gap-gutter-md">
        {blockers?.length === 0 && (
          <Field label={`Escribe ${me.email} para confirmar`}>
            <input required autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} className={inputClass} />
          </Field>
        )}
        <div className="flex justify-end gap-gutter-sm">
          <button type="button" onClick={onClose} className={buttonSecondary}>{blockers?.length ? 'Entendido' : 'Cancelar'}</button>
          {blockers?.length === 0 && <button disabled={busy || !text.trim()} className={`${buttonPrimary} bg-error!`}>{busy ? 'Eliminando…' : 'Eliminar mi cuenta'}</button>}
        </div>
      </form>
    </Dialog>
  );
}
