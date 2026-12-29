'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { normalizeFamilyName, RoleDescription, RoleLabel, type Role } from '@colectia/domain';
import { AppShell, type ShellContext } from '@/components/app-shell';
import { buttonGhost, buttonPrimary, buttonSecondary, Card, Dialog, Field, inputClass, Notice, rowMeta, rowTitle } from '@/components/ui';
import { api, postForm } from '@/lib/api';
import { groupLinks } from '@/components/nav';

interface Family {
  id: string;
  displayName: string;
  active: boolean;
  anonymizedAt: string | null;
}
interface Overview {
  families: Family[];
  memberships: { id: string; role: Role; user: { email: string; name: string | null }; family: { displayName: string } | null }[];
  invitations: { id: string; email: string; role: Role; familyId: string | null; expiresAt: string }[];
}
interface GroupItem {
  id: string;
  name: string;
  school: string;
  roles: Role[];
  periods: { id: string; year: number; status: string }[];
}

const th = 'px-gutter-md py-2.5 text-label-sm text-on-surface-variant text-left';
const td = 'px-gutter-md py-2.5 text-body-md';

export function Members({ groupId }: { groupId: string }) {
  const [data, setData] = useState<{ o: Overview; g?: GroupItem } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    Promise.all([api<Overview>(`/groups/${groupId}/admin`), api<GroupItem[]>('/me/groups')])
      .then(([o, gs]) => setData({ o, g: gs.find((g) => g.id === groupId) }))
      .catch((e: Error) => setError(e.message));
  }, [groupId]);
  useEffect(load, [load]);

  const period = data?.g?.periods.find((p) => p.status === 'OPEN') ?? data?.g?.periods[0];
  const context: ShellContext | undefined = data?.g && {
    groupId,
    periodId: period?.id,
    groupName: data.g.name,
    schoolName: data.g.school,
    year: period?.year,
    links: groupLinks(groupId, period?.id, data.g.roles, 'miembros'),
  };

  return (
    <AppShell title="Miembros y familias" context={context || undefined}>
      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <p className="text-body-md text-on-surface-variant">Cargando…</p>}
      {data && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md items-start">
          <div className="lg:col-span-5 flex flex-col gap-gutter-md">
            <Families groupId={groupId} periodId={period?.status === 'OPEN' ? period.id : undefined} families={data.o.families} onChange={load} />
          </div>
          <div className="lg:col-span-7 flex flex-col gap-gutter-md">
            {data.o.memberships.filter((m) => m.role === 'ADMIN').length === 1 && !data.o.invitations.some((i) => i.role === 'ADMIN') && (
              <SoleAdminHint groupId={groupId} />
            )}
            <Invite groupId={groupId} families={data.o.families.filter((f) => f.active)} onChange={load} />
            <MemberList groupId={groupId} o={data.o} onChange={load} />
          </div>
        </div>
      )}
    </AppShell>
  );
}

/**
 * Solo lo ve el administrador (esta página es suya). Una sugerencia, no una alarma: se
 * puede cerrar y no vuelve en ese navegador. Desaparece sola si hay un segundo admin
 * o una invitación de admin pendiente.
 */
function SoleAdminHint({ groupId }: { groupId: string }) {
  const key = `colectia:sole-admin-hint:${groupId}`;
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    // Leer localStorage solo en el navegador, después de montar.
    const t = setTimeout(() => setHidden(window.localStorage.getItem(key) === '1'), 0);
    return () => clearTimeout(t);
  }, [key]);
  if (hidden) return null;
  return (
    <Notice>
      <span className="flex items-start justify-between gap-gutter-sm">
        <span>Eres el único administrador. Si invitas a otra persona de la directiva como administradora, el curso no queda sin gestión si algún día no puedes seguir.</span>
        <button
          type="button"
          aria-label="Cerrar sugerencia"
          onClick={() => {
            window.localStorage.setItem(key, '1');
            setHidden(true);
          }}
          className="shrink-0 text-label-lg text-on-surface-variant hover:text-on-surface"
        >
          ×
        </button>
      </span>
    </Notice>
  );
}

interface PlanMissingFamilies {
  planId: string;
  concept: string;
  families: { id: string; displayName: string }[];
}

/**
 * Tras crear o importar familias: los cobros con cuotas por vencer que no las incluyen.
 * Un cobro solo genera cuotas para las familias que existían al crearlo.
 */
function PendingPlansNotice({ groupId, periodId, plans, onClose }: { groupId: string; periodId: string; plans: PlanMissingFamilies[]; onClose: () => void }) {
  const names = [...new Set(plans.flatMap((p) => p.families.map((f) => f.displayName)))];
  return (
    <Notice>
      <span className="block">
        {names.length === 1 ? `${names[0]} no tiene` : `${names.length} familias no tienen`} cuotas de {plans.length === 1 ? 'un cobro ya creado' : 'cobros ya creados'}:{' '}
        {plans.map((p) => p.concept).join(', ')}.
      </span>
      <span className="flex flex-wrap gap-gutter-sm mt-2">
        <Link href={`/g/${groupId}/p/${periodId}?cobros=1`} className={buttonPrimary}>
          Ir a Cobros para agregarlas
        </Link>
        <button type="button" onClick={onClose} className={buttonGhost}>
          Ahora no
        </button>
      </span>
    </Notice>
  );
}

function Families({ groupId, periodId, families, onChange }: { groupId: string; periodId?: string; families: Family[]; onChange: () => void }) {
  const [name, setName] = useState('');
  const [pendingPlans, setPendingPlans] = useState<PlanMissingFamilies[]>([]);

  /** Revisa si hay cobros vigentes que no incluyen a las familias recién creadas. */
  function checkPlans() {
    if (!periodId) return;
    api<PlanMissingFamilies[]>(`/groups/${groupId}/periods/${periodId}/plans-missing-families`)
      .then(setPendingPlans)
      .catch(() => setPendingPlans([]));
  }
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Family | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api(`/groups/${groupId}/families`, { method: 'POST', body: JSON.stringify({ displayName: name }) });
      setName('');
      onChange();
      checkPlans();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const preview = name.trim() ? normalizeFamilyName(name) : null;

  async function toggle(f: Family) {
    await api(`/groups/${groupId}/families/${f.id}/active`, { method: 'POST', body: JSON.stringify({ active: !f.active }) });
    onChange();
  }

  return (
    <Card className="flex flex-col gap-gutter-md">
      <header className="flex flex-col sm:flex-row items-start justify-between gap-gutter-sm">
        <div>
          <h2 className="font-headline font-semibold text-title-md text-on-surface">Familias ({families.filter((f) => f.active).length})</h2>
          <p className="text-body-md text-on-surface-variant">Unidad de cobro de las cuotas. Se nombran con los apellidos del estudiante, siempre como «Familia Apellido Apellido». No se guardan RUT ni otros datos de los estudiantes.</p>
        </div>
        <button onClick={() => setImporting(true)} className={`${buttonSecondary} shrink-0`}>Importar Excel</button>
      </header>
      {importing && (
        <ImportDialog
          groupId={groupId}
          onClose={() => setImporting(false)}
          onDone={() => {
            setImporting(false);
            onChange();
            checkPlans();
          }}
        />
      )}
      <form onSubmit={add} className="grid sm:grid-cols-[1fr_auto] gap-x-gutter-sm gap-y-1">
        <FamilyNameInput value={name} onChange={setName} />
        <div className="sm:order-last sm:col-span-2"><FamilyNameHint preview={preview} /></div>
        <button disabled={preview !== null && !preview.ok} className={`${buttonPrimary} mt-2 sm:mt-0`}>Agregar</button>
      </form>
      {error && <Notice tone="error">{error}</Notice>}
      {periodId && pendingPlans.length > 0 && <PendingPlansNotice groupId={groupId} periodId={periodId} plans={pendingPlans} onClose={() => setPendingPlans([])} />}
      <ul className="divide-y divide-outline-variant/40">
        {families.length === 0 && <li className="py-2 text-body-md text-on-surface-variant">Aún no hay familias.</li>}
        {families.map((f) =>
          editing === f.id ? (
            <li key={f.id} className="py-2">
              <RenameFamily
                groupId={groupId}
                family={f}
                onCancel={() => setEditing(null)}
                onSaved={() => {
                  setEditing(null);
                  onChange();
                }}
              />
            </li>
          ) : (
            <li key={f.id} className="py-2 flex items-center justify-between gap-gutter-sm">
              <span className={f.active ? 'text-label-lg text-on-surface' : 'text-label-lg text-on-surface-variant line-through'}>{f.displayName}</span>
              {f.anonymizedAt ? (
                <span className="shrink-0 px-2.5 text-label-sm font-normal text-on-surface-variant">Datos eliminados</span>
              ) : (
                <span className="flex flex-wrap justify-end gap-1 shrink-0">
                  <button onClick={() => setEditing(f.id)} className={buttonGhost}>Editar</button>
                  <button onClick={() => toggle(f)} className={buttonGhost}>{f.active ? 'Desactivar' : 'Reactivar'}</button>
                  {!f.active && <button onClick={() => setDeleting(f)} className={`${buttonGhost} text-error!`}>Eliminar datos</button>}
                </span>
              )}
            </li>
          ),
        )}
      </ul>
      {deleting && (
        <DeleteFamilyDialog
          groupId={groupId}
          family={deleting}
          onClose={() => setDeleting(null)}
          onDone={() => {
            setDeleting(null);
            onChange();
          }}
        />
      )}
    </Card>
  );
}

/** Campo de apellidos con el prefijo fijo "Familia", para que todos los nombres queden iguales. */
function FamilyNameInput({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <div className="flex flex-1 min-w-0 items-stretch rounded-md border border-outline-variant bg-surface-container-lowest focus-within:border-primary focus-within:ring-1 focus-within:ring-primary">
      <span className="px-3 flex items-center text-body-md text-on-surface-variant border-r border-outline-variant/60 bg-surface-container-low rounded-l-md">Familia</span>
      <input
        required
        aria-label="Apellidos del estudiante"
        placeholder="Pérez González"
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="flex-1 min-w-0 bg-transparent px-3 py-2.5 text-body-md text-on-surface placeholder:text-on-surface-variant outline-none"
      />
    </div>
  );
}

function FamilyNameHint({ preview }: { preview: ReturnType<typeof normalizeFamilyName> | null }) {
  if (!preview) return <p className="text-label-sm font-normal text-on-surface-variant">Apellidos del estudiante, sin números ni curso. Si dos familias comparten apellido, agrega un nombre entre paréntesis: Castro (Cristian).</p>;
  return preview.ok ? (
    <p className="text-label-sm font-normal text-on-surface-variant">Quedará como «{preview.name}».</p>
  ) : (
    <p className="text-label-sm font-normal text-error">{preview.message}</p>
  );
}

function RenameFamily({ groupId, family, onCancel, onSaved }: { groupId: string; family: Family; onCancel: () => void; onSaved: () => void }) {
  const [name, setName] = useState(family.displayName.replace(/^Familia\s+/i, ''));
  const [error, setError] = useState<string | null>(null);
  const preview = name.trim() ? normalizeFamilyName(name) : null;
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api(`/groups/${groupId}/families/${family.id}`, { method: 'POST', body: JSON.stringify({ displayName: name }) });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return (
    <form onSubmit={save} className="flex flex-col gap-1">
      <FamilyNameInput value={name} onChange={setName} autoFocus />
      <FamilyNameHint preview={preview} />
      <div className="flex justify-end gap-gutter-sm">
        <button type="button" onClick={onCancel} className={buttonSecondary}>Cancelar</button>
        <button disabled={preview !== null && !preview.ok} className={buttonPrimary}>Guardar</button>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
    </form>
  );
}

/** Solo aparece en familias desactivadas. Es irreversible: se confirma escribiendo el nombre. */
function DeleteFamilyDialog({ groupId, family, onClose, onDone }: { groupId: string; family: Family; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/groups/${groupId}/families/${family.id}/anonymize`, { method: 'POST', body: JSON.stringify({ confirmation: text }) });
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <Dialog title="Eliminar datos de la familia" onClose={onClose}>
      <p className="text-body-md text-on-surface">Úsalo cuando la familia dejó el curso o pide que se eliminen sus datos. No se puede deshacer.</p>
      <ul className="list-disc pl-5 flex flex-col gap-1 text-body-md text-on-surface-variant">
        <li>Su nombre pasa a «Familia retirada» con un número, también en la bitácora.</li>
        <li>Se borran sus notas y los motivos por los que se le eximió de una cuota.</li>
        <li>Sus comprobantes de pago se conservan hasta que se cierre el período y ahí se borran. Los de períodos ya cerrados se borran ahora.</li>
        <li>Sus apoderados dejan de ver el curso como apoderados. Sus cuentas no se eliminan.</li>
        <li>Se conservan los pagos, las cuotas y el saldo.</li>
      </ul>
      <form onSubmit={submit} className="flex flex-col gap-gutter-md">
        <Field label={`Escribe «${family.displayName}» para confirmar`}>
          <input required autoFocus autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} className={inputClass} />
        </Field>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-gutter-sm">
          <button type="button" onClick={onClose} className={buttonSecondary}>Cancelar</button>
          <button disabled={busy || !text.trim()} className={`${buttonPrimary} bg-error!`}>{busy ? 'Eliminando…' : 'Eliminar datos'}</button>
        </div>
      </form>
    </Dialog>
  );
}

function Invite({ groupId, families, onChange }: { groupId: string; families: Family[]; onChange: () => void }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('GUARDIAN');
  const [familyId, setFamilyId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLink(null);
    try {
      const res = await api<{ devLink?: string }>(`/groups/${groupId}/invitations`, {
        method: 'POST',
        body: JSON.stringify({ email, role, familyId: role === 'GUARDIAN' ? familyId || undefined : undefined }),
      });
      setLink(res.devLink ?? null);
      setEmail('');
      onChange();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Card className="flex flex-col gap-gutter-md">
      <header>
        <h2 className="font-headline font-semibold text-title-md text-on-surface">Invitar</h2>
        <p className="text-body-md text-on-surface-variant">La persona recibe un enlace válido por 14 días. Al aceptarlo, acepta la política de privacidad.</p>
      </header>
      <form onSubmit={submit} className="flex flex-col gap-gutter-md">
        <Field label="Correo electrónico">
          <input required type="email" placeholder="apoderado@correo.cl" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
        </Field>
        <div className="grid grid-cols-2 gap-gutter-md">
          <Field label="Rol">
            <select value={role} onChange={(e) => setRole(e.target.value as Role)} className={inputClass}>
              {(['GUARDIAN', 'TREASURER', 'BOARD', 'ADMIN'] as Role[]).map((r) => (
                <option key={r} value={r}>{RoleLabel[r]}</option>
              ))}
            </select>
          </Field>
          {role === 'GUARDIAN' && (
            <Field label="Familia">
              <select required value={familyId} onChange={(e) => setFamilyId(e.target.value)} className={inputClass}>
                <option value="">Selecciona</option>
                {families.map((f) => (
                  <option key={f.id} value={f.id}>{f.displayName}</option>
                ))}
              </select>
            </Field>
          )}
        </div>
        <p className="text-body-md text-on-surface-variant rounded-md bg-surface-container-low px-3 py-2">
          <span className="text-on-surface">{RoleLabel[role]}:</span> {RoleDescription[role]}
        </p>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end">
          <button className={buttonPrimary}>Crear invitación</button>
        </div>
      </form>
      {link && (
        <Notice>
          Invitación creada. Mientras no haya envío de correo, comparte este enlace:{' '}
          <a href={link} className="break-all text-primary underline">{link}</a>
        </Notice>
      )}
    </Card>
  );
}

type Member = Overview['memberships'][number];

function MemberList({ groupId, o, onChange }: { groupId: string; o: Overview; onChange: () => void }) {
  const [roleFor, setRoleFor] = useState<Member | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      onChange();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  const who = (m: Member) => m.user.name ?? m.user.email;
  const remove = (m: Member) => {
    if (!window.confirm(`¿Quitar el rol ${RoleLabel[m.role]} a ${who(m)}? Dejará de ver el curso con ese rol. Queda registrado en la bitácora.`)) return;
    run(() => api(`/groups/${groupId}/memberships/${m.id}/remove`, { method: 'POST' }));
  };
  const revoke = (id: string, email: string) => {
    if (!window.confirm(`¿Cancelar la invitación a ${email}? El enlace dejará de funcionar.`)) return;
    run(() => api(`/groups/${groupId}/invitations/${id}/revoke`, { method: 'POST' }));
  };

  return (
    <Card className="p-0! overflow-hidden">
      <header className="px-gutter-lg pt-gutter-lg pb-gutter-md">
        <h2 className="font-headline font-semibold text-title-md text-on-surface">Miembros</h2>
        {error && <div className="mt-gutter-sm"><Notice tone="error">{error}</Notice></div>}
      </header>
      <div className="relative overflow-x-auto">
        <table className="stack-table w-full">
          <thead className="bg-surface-container-low border-y border-outline-variant/60">
            <tr>
              <th className={th}>Persona</th>
              <th className={th}>Rol</th>
              <th className={th}><span className="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody>
            {o.memberships.map((m) => (
              <tr key={m.id} className="border-b border-outline-variant/40 last:border-0">
                <td className={`${td} stack-title`}>
                  <div className="text-on-surface">
                    <span className={rowTitle}>{who(m)}</span>
                    {m.family && <span className={rowMeta}>{m.family.displayName}</span>}
                  </div>
                  {m.user.name && <div className="text-label-sm font-normal text-on-surface-variant">{m.user.email}</div>}
                </td>
                <td className={`${td} stack-end`}>{RoleLabel[m.role]}</td>
                <td className={`${td} stack-actions text-right`}>
                  {m.role !== 'GUARDIAN' && <button onClick={() => setRoleFor(m)} className={buttonGhost}>Cambiar rol</button>}
                  <button onClick={() => remove(m)} className={`${buttonGhost} text-error!`}>Quitar</button>
                </td>
              </tr>
            ))}
            {o.invitations.map((i) => (
              <tr key={i.id} className="border-b border-outline-variant/40 last:border-0 bg-surface-container-low/60">
                <td className={`${td} stack-title text-on-surface-variant`}>
                  <div className={`${rowTitle} break-all`}>{i.email}</div>
                  <span className="inline-block mt-1 px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container text-label-sm whitespace-nowrap">Invitación pendiente</span>
                </td>
                <td className={`${td} stack-end`}>{RoleLabel[i.role]}</td>
                <td className={`${td} stack-actions text-right`}>
                  <button onClick={() => revoke(i.id, i.email)} className={`${buttonGhost} text-error!`}>Cancelar</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {roleFor && (
        <RoleDialog
          groupId={groupId}
          member={roleFor}
          name={who(roleFor)}
          onClose={() => setRoleFor(null)}
          onSaved={() => {
            setRoleFor(null);
            onChange();
          }}
        />
      )}
    </Card>
  );
}

function RoleDialog({ groupId, member, name, onClose, onSaved }: { groupId: string; member: Member; name: string; onClose: () => void; onSaved: () => void }) {
  const options = (['ADMIN', 'TREASURER', 'BOARD'] as const).filter((r) => r !== member.role);
  const [role, setRole] = useState<(typeof options)[number]>(options[0]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/groups/${groupId}/memberships/${member.id}/role`, { method: 'POST', body: JSON.stringify({ role }) });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <Dialog title="Cambiar rol" onClose={onClose}>
      <p className="text-body-md text-on-surface-variant">{name} hoy es {RoleLabel[member.role]}.</p>
      <form onSubmit={submit} className="flex flex-col gap-gutter-md">
        <div role="radiogroup" aria-label="Nuevo rol" className="flex flex-col gap-gutter-sm">
          {options.map((r) => (
            <label key={r} className="flex items-start gap-gutter-sm text-body-md">
              <input type="radio" name="role" checked={role === r} onChange={() => setRole(r)} className="mt-1 accent-primary" />
              <span>
                <span className="text-on-surface">{RoleLabel[r]}</span>
                <span className="block text-on-surface-variant">{RoleDescription[r]}</span>
              </span>
            </label>
          ))}
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-gutter-sm">
          <button type="button" onClick={onClose} className={buttonSecondary}>Cancelar</button>
          <button disabled={busy} className={buttonPrimary}>{busy ? 'Guardando…' : 'Cambiar rol'}</button>
        </div>
      </form>
    </Dialog>
  );
}

interface ImportResult {
  dryRun: boolean;
  rows: { line: number; displayName: string; email?: string; action: 'create' | 'skip' }[];
  errors: { line: number; message: string }[];
  created: number;
  invited: number;
  /** Quedaron fuera por el tope de invitaciones. */
  notInvited: number;
}

/** Plantilla CSV con punto y coma: Excel en español la abre en columnas. */
function downloadTemplate() {
  const csv = '\uFEFFFamilia;Correo apoderado\nFamilia Pérez;apoderado@correo.cl\nFamilia Soto;\n';
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'plantilla-familias.csv';
  a.click();
  URL.revokeObjectURL(url);
}

function ImportDialog({ groupId, onClose, onDone }: { groupId: string; onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [invite, setInvite] = useState(false);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(dryRun: boolean) {
    if (!file) return;
    setBusy(true);
    setError(null);
    const body = new FormData();
    body.append('invite', String(invite));
    body.append('file', file);
    try {
      const res = await postForm<ImportResult>(`/groups/${groupId}/families/import${dryRun ? '?dryRun=1' : ''}`, body);
      if (dryRun) setPreview(res);
      else setResult(res);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const toCreate = preview?.rows.filter((r) => r.action === 'create').length ?? 0;
  const withEmail = preview?.rows.filter((r) => r.email).length ?? 0;

  if (result) {
    return (
      <Dialog title="Importación lista" onClose={onDone}>
        <Notice>
          Se crearon {result.created} familia(s){result.invited ? ` y se enviaron ${result.invited} invitación(es)` : ''}.
          {result.errors.length ? ` ${result.errors.length} fila(s) con error no se importaron.` : ''}
        </Notice>
        {result.notInvited > 0 && (
          <Notice>
            Faltan {result.notInvited} invitación(es): llegaste al máximo por ahora. Mañana importa la misma planilla y saldrán las que faltan; las familias no se repiten.
          </Notice>
        )}
        <div className="flex justify-end">
          <button onClick={onDone} className={buttonPrimary}>Listo</button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title="Importar familias" onClose={onClose}>
      <p className="text-body-md text-on-surface-variant">
        Sube un Excel (.xlsx) o CSV con una columna <span className="text-on-surface">Familia</span> y, si quieres, <span className="text-on-surface">Correo apoderado</span>. Las familias que ya existen se omiten.{' '}
        <button type="button" onClick={downloadTemplate} className="text-primary underline">Descargar plantilla</button>
      </p>
      <Field label="Planilla">
        <input
          type="file"
          accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setPreview(null);
          }}
          className={inputClass}
        />
      </Field>
      <label className="flex items-start gap-2 text-body-md text-on-surface">
        <input type="checkbox" checked={invite} onChange={(e) => setInvite(e.target.checked)} className="mt-1 accent-primary" />
        Enviar invitación por correo a cada apoderado de la planilla (válida 14 días).
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      {preview && (
        <div className="flex flex-col gap-gutter-sm">
          <p className="text-body-md text-on-surface">
            {toCreate} familia(s) nuevas, {preview.rows.length - toCreate} ya existentes{invite ? `, ${withEmail} con correo para invitar` : ''}.
          </p>
          <ul className="max-h-60 overflow-y-auto divide-y divide-outline-variant/40 border border-outline-variant/60 rounded-md">
            {preview.rows.map((r) => (
              <li key={r.line} className="px-3 py-1.5 flex items-center justify-between gap-gutter-sm text-body-md">
                <span className={r.action === 'skip' ? 'text-on-surface-variant' : 'text-on-surface'}>
                  {r.displayName}
                  {r.email && <span className="text-label-sm font-normal text-on-surface-variant"> · {r.email}</span>}
                </span>
                <span className="text-label-sm text-on-surface-variant">{r.action === 'create' ? 'Nueva' : 'Ya existe'}</span>
              </li>
            ))}
            {preview.errors.map((e) => (
              <li key={`e${e.line}`} className="px-3 py-1.5 text-label-sm text-error">{e.line ? `Fila ${e.line}: ` : ''}{e.message}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex justify-end gap-gutter-sm">
        <button type="button" onClick={onClose} className={buttonSecondary}>Cancelar</button>
        {preview ? (
          <button disabled={busy || (toCreate === 0 && !(invite && withEmail))} onClick={() => send(false)} className={buttonPrimary}>
            {busy ? 'Importando…' : `Importar ${toCreate} familia(s)`}
          </button>
        ) : (
          <button disabled={busy || !file} onClick={() => send(true)} className={buttonPrimary}>{busy ? 'Revisando…' : 'Revisar'}</button>
        )}
      </div>
    </Dialog>
  );
}
