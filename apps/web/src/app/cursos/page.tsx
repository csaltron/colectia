'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ANNUAL_PRICE_CLP, formatClp, RoleLabel, TRIAL_DAYS, trialDaysLeft, trialEnd, type CourseCreationAccess, type Role } from '@colectia/domain';
import { AppShell } from '@/components/app-shell';
import { PlanRequestDialog, type OwnRequest } from '@/components/plan-request';
import { buttonGhost, buttonPrimary, buttonSecondary, Card, Dialog, Field, inputClass, Notice, parseClpInput } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

interface GroupItem {
  id: string;
  name: string;
  school: string;
  roles: Role[];
  periods: { id: string; year: number; status: string }[];
  /** Solo si administra el curso. */
  trialEndsAt?: string;
  founder?: boolean;
}

const fecha = (d: Date) => d.toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' });

export default function CursosPage() {
  const [groups, setGroups] = useState<GroupItem[] | null>(null);
  const [error, setError] = useState<{ message: string; auth: boolean } | null>(null);
  const [creating, setCreating] = useState(false);
  const [access, setAccess] = useState<CourseCreationAccess | null>(null);
  const [limitInfo, setLimitInfo] = useState(false);
  const [requests, setRequests] = useState<OwnRequest[]>([]);
  /** 'course' = pedir otro curso; un curso = pedir su plan de pago. */
  const [requesting, setRequesting] = useState<'course' | GroupItem | null>(null);

  useEffect(() => {
    api<CourseCreationAccess>('/me/course-creation').then(setAccess).catch(() => setAccess(null));
    api<OwnRequest[]>('/me/plan-requests').then(setRequests).catch(() => undefined);
    api<GroupItem[]>('/me/groups')
      .then(setGroups)
      .catch((e) => setError({ message: e.message, auth: e instanceof ApiError && e.status === 401 }));
  }, []);

  const waiting = requests.some((r) => r.kind === 'MORE_COURSES' && r.status === 'PENDING');
  const askCourse = () => {
    setLimitInfo(false);
    setRequesting('course');
  };

  return (
    <AppShell title="Mis cursos" actions={groups && <CreateCourseAction access={access} hasCourses={groups.length > 0} onCreate={() => setCreating(true)} onLimit={() => setLimitInfo(true)} />}>
      {creating && <CreateGroupDialog onClose={() => setCreating(false)} />}
      {limitInfo && access && <LimitDialog access={access} waiting={waiting} onAsk={askCourse} onClose={() => setLimitInfo(false)} />}
      {requesting && (
        <PlanRequestDialog
          course={requesting === 'course' ? undefined : requesting}
          onClose={() => setRequesting(null)}
          onSent={(r) => {
            setRequests([r, ...requests]);
            setRequesting(null);
          }}
        />
      )}
      {error && (
        <Notice tone="error">
          {error.auth ? 'Inicia sesión para continuar.' : error.message}{' '}
          {error.auth && <Link href="/login" className="underline">Ingresar</Link>}
        </Notice>
      )}
      {!groups && !error && <p className="text-body-md text-on-surface-variant">Cargando…</p>}
      {groups?.length === 0 && access && <NoCourses access={access} waiting={waiting} onCreate={() => setCreating(true)} onAsk={askCourse} />}
      {groups && groups.length > 0 && waiting && <Notice>Recibimos tu solicitud para crear un curso. Te responderemos por correo.</Notice>}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
        {groups?.map((g) => (
          <Card key={g.id} className="flex flex-col gap-gutter-sm">
            <div>
              <p className="text-label-sm text-primary">{g.roles.map((r) => RoleLabel[r]).join(' · ')}</p>
              <h2 className="font-headline font-semibold text-title-md text-on-surface">{g.name}</h2>
              <p className="text-body-md text-on-surface-variant">{g.school}</p>
            </div>
            <div className="flex flex-wrap gap-gutter-sm">
              {g.periods.map((p) => (
                <Link
                  key={p.id}
                  href={`/g/${g.id}/p/${p.id}`}
                  className="px-3 py-1.5 rounded-full bg-primary-container text-on-primary-container text-label-lg hover:opacity-90"
                >
                  Período {p.year}
                  {p.status === 'CLOSED' ? ' · cerrado' : ''}
                </Link>
              ))}
            </div>
            {g.trialEndsAt && !g.founder && (
              <TrialStatus endsAt={new Date(g.trialEndsAt)} requested={requests.some((r) => r.groupId === g.id && r.status === 'PENDING')} onAsk={() => setRequesting(g)} />
            )}
          </Card>
        ))}
      </div>
    </AppShell>
  );
}

const cursos = (n: number) => `${n} ${n === 1 ? 'curso' : 'cursos'}`;

/** Primera pantalla de quien se registra sin invitación. */
function NoCourses({ access, waiting, onCreate, onAsk }: { access: CourseCreationAccess; waiting: boolean; onCreate: () => void; onAsk: () => void }) {
  if (access.allowed) {
    return (
      <Card className="flex flex-col items-start gap-gutter-md">
        <div className="flex flex-col gap-1">
          <h2 className="font-headline font-semibold text-title-md text-on-surface">Crea tu curso y pruébalo {TRIAL_DAYS} días gratis</h2>
          <p className="text-body-md text-on-surface-variant">Para la directiva. No pedimos datos de pago.</p>
        </div>
        <button type="button" onClick={onCreate} className={buttonPrimary}>+ Crear curso</button>
        <p className="text-body-md text-on-surface-variant">¿Tu curso ya usa Colectia? No crees otro: pide una invitación a su tesorería.</p>
      </Card>
    );
  }
  return (
    <Card className="flex flex-col items-start gap-gutter-md">
      <p className="text-body-md text-on-surface">Aún no perteneces a ningún curso. Si tu curso ya usa Colectia, pide una invitación a su tesorería.</p>
      {waiting ? (
        <p className="text-body-md text-on-surface-variant">Recibimos tu solicitud para crear un curso. Te responderemos por correo.</p>
      ) : (
        <>
          <p className="text-body-md text-on-surface-variant">¿Eres de la directiva y quieres crear uno? El equipo de Colectia habilita tu cuenta.</p>
          <button type="button" onClick={onAsk} className={buttonPrimary}>Quiero crear un curso</button>
        </>
      )}
    </Card>
  );
}

/** Prueba del curso, solo para quien lo administra. */
function TrialStatus({ endsAt, requested, onAsk }: { endsAt: Date; requested: boolean; onAsk: () => void }) {
  const left = trialDaysLeft(endsAt, new Date());
  return (
    <div className="mt-auto border-t border-outline-variant/40 pt-gutter-sm flex flex-wrap items-center justify-between gap-gutter-sm">
      <p className="text-body-md text-on-surface-variant">
        {left === 0 ? `La prueba gratis terminó el ${fecha(endsAt)}` : `Prueba gratis hasta el ${fecha(endsAt)}`}
      </p>
      {requested ? (
        <span className="text-label-sm font-normal text-on-surface-variant">Plan de pago solicitado</span>
      ) : (
        <button type="button" onClick={onAsk} className={buttonGhost}>Contratar plan</button>
      )}
    </div>
  );
}

/**
 * El tope se informa donde está la acción, no con un aviso permanente:
 * - sin permiso, o sin cursos (la pantalla ya lo ofrece): no se muestra nada;
 * - curso de prueba disponible: botón secundario, porque la mayoría son apoderados;
 * - permiso con cupo: el botón y, al lado, cuántos quedan;
 * - tope alcanzado: el botón sigue visible pero atenuado y explica por qué al tocarlo.
 */
function CreateCourseAction({ access, hasCourses, onCreate, onLimit }: { access: CourseCreationAccess | null; hasCourses: boolean; onCreate: () => void; onLimit: () => void }) {
  if (!access || access.reason === 'NOT_AUTHORIZED' || (access.allowed && !hasCourses)) return null;
  if (access.allowed && access.selfService) return <button type="button" onClick={onCreate} className={buttonSecondary}>+ Crear curso</button>;
  if (access.reason === 'LIMIT_REACHED') {
    return (
      <button type="button" onClick={onLimit} title={`Usaste ${access.used} de ${access.limit}`} className={`${buttonSecondary} opacity-60`}>
        + Crear curso
      </button>
    );
  }
  const left = access.limit === null ? null : access.limit - access.used;
  return (
    <div className="flex items-center gap-gutter-sm">
      {left !== null && <span className="text-label-sm font-normal text-on-surface-variant">Te {left === 1 ? 'queda' : 'quedan'} {cursos(left)}</span>}
      <button onClick={onCreate} className={buttonPrimary}>+ Crear curso</button>
    </div>
  );
}

function LimitDialog({ access, waiting, onAsk, onClose }: { access: CourseCreationAccess; waiting: boolean; onAsk: () => void; onClose: () => void }) {
  return (
    <Dialog title="Llegaste a tu máximo de cursos" onClose={onClose}>
      <div className="flex flex-col gap-gutter-md">
        <p className="text-body-md text-on-surface">
          Tu cuenta puede crear {cursos(access.limit ?? 0)} y ya {access.used === 1 ? 'creaste 1' : `creaste ${access.used}`}. Los cursos donde te invitan no cuentan.
        </p>
        {waiting && <p className="text-body-md text-on-surface-variant">Ya recibimos tu solicitud para crear otro. Te responderemos por correo.</p>}
        <div className="flex justify-end gap-gutter-sm">
          <button type="button" onClick={onClose} className={waiting ? buttonPrimary : buttonSecondary}>Entendido</button>
          {!waiting && <button type="button" onClick={onAsk} className={buttonPrimary}>Pedir otro curso</button>}
        </div>
      </div>
    </Dialog>
  );
}

function CreateGroupDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [form, setForm] = useState({ schoolName: '', commune: '', groupName: '', year: String(new Date().getFullYear() + 1), opening: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const opening = parseClpInput(form.opening);
      const res = await api<{ groupId: string; periodId: string }>('/groups', {
        method: 'POST',
        body: JSON.stringify({
          schoolName: form.schoolName,
          commune: form.commune || undefined,
          groupName: form.groupName,
          year: Number(form.year),
          openingBalance: Number.isNaN(opening) ? 0 : opening,
        }),
      });
      router.push(`/g/${res.groupId}/miembros`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Dialog title="Crear curso" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-gutter-md">
        <Field label="Establecimiento">
          <input required minLength={2} placeholder="Colegio Los Robles" value={form.schoolName} onChange={set('schoolName')} className={inputClass} />
        </Field>
        <div className="grid grid-cols-2 gap-gutter-md">
          <Field label="Curso">
            <input required minLength={2} placeholder="4° Básico B" value={form.groupName} onChange={set('groupName')} className={inputClass} />
          </Field>
          <Field label="Comuna (opcional)">
            <input placeholder="Ñuñoa" value={form.commune} onChange={set('commune')} className={inputClass} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-gutter-md">
          <Field label="Año académico">
            <input required inputMode="numeric" value={form.year} onChange={set('year')} className={inputClass} />
          </Field>
          <Field label="Fondo inicial (CLP)" hint="Lo que traspasa la directiva anterior.">
            <input inputMode="numeric" placeholder="0" value={form.opening} onChange={set('opening')} className={`${inputClass} tabular-nums`} />
          </Field>
        </div>
        <Notice>
          <p>
            {TRIAL_DAYS} días gratis, hasta el {fecha(trialEnd(new Date()))}. Después, {formatClp(ANNUAL_PRICE_CLP)} al año por curso, con IVA incluido. No se cobra solo ni pedimos datos de pago.
          </p>
          <p className="mt-2">Al crearlo, declaras que la directiva del curso te autorizó. Quedarás como administrador.</p>
        </Notice>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-gutter-sm">
          <button type="button" onClick={onClose} className={buttonSecondary}>Cancelar</button>
          <button disabled={busy} className={buttonPrimary}>{busy ? 'Creando…' : 'Crear curso'}</button>
        </div>
      </form>
    </Dialog>
  );
}
