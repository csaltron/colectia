'use client';

import { useCallback, useEffect, useState } from 'react';
import { AUDIT_CATEGORIES, type AuditCategory, type Role } from '@colectia/domain';
import { AppShell, type ShellContext } from '@/components/app-shell';
import { groupLinks } from '@/components/nav';
import { buttonSecondary, Card, inputClass, Notice } from '@/components/ui';
import { api } from '@/lib/api';

interface Person {
  id: string;
  name: string | null;
  email: string | null;
}
interface Entry {
  id: string;
  createdAt: string;
  action: string;
  label: string;
  category: AuditCategory | null;
  actor: Person;
  subject: string | null;
  details: string[];
}
interface Page {
  entries: Entry[];
  nextCursor: string | null;
  people: Person[];
}
interface GroupItem {
  id: string;
  name: string;
  school: string;
  roles: Role[];
  periods: { id: string; year: number; status: string }[];
}

const TZ = 'America/Santiago';
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('es-CL', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const dayTitle = (iso: string) => {
  const s = new Date(iso).toLocaleDateString('es-CL', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const time = (iso: string) => new Date(iso).toLocaleTimeString('es-CL', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const who = (p: Person) => p.name || p.email || 'Persona eliminada';

const tone: Record<AuditCategory, string> = {
  movements: 'bg-primary-container text-on-primary-container',
  contributions: 'bg-secondary-container text-on-secondary-container',
  activities: 'bg-warning-container text-on-warning-container',
  members: 'bg-surface-container text-on-surface',
  course: 'bg-surface-container-high text-on-surface',
  views: 'bg-surface-container-low text-on-surface-variant',
};

/** Bitácora del curso: quién hizo qué y cuándo. Solo lectura; nada se borra. */
export function AuditLogView({ groupId }: { groupId: string }) {
  const [g, setG] = useState<GroupItem | undefined>();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [category, setCategory] = useState<AuditCategory | ''>('');
  const [actorId, setActorId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<GroupItem[]>('/me/groups')
      .then((gs) => setG(gs.find((x) => x.id === groupId)))
      .catch((e: Error) => setError(e.message));
  }, [groupId]);

  const fetchPage = useCallback(
    (cursor?: string) => {
      const q = new URLSearchParams();
      if (category) q.set('category', category);
      if (actorId) q.set('actorId', actorId);
      if (cursor) q.set('cursor', cursor);
      return api<Page>(`/groups/${groupId}/audit?${q}`);
    },
    [groupId, category, actorId],
  );

  useEffect(() => {
    setEntries(null);
    fetchPage()
      .then((p) => {
        setEntries(p.entries);
        setNext(p.nextCursor);
        setPeople(p.people);
      })
      .catch((e: Error) => setError(e.message));
  }, [fetchPage]);

  async function more() {
    if (!next) return;
    setBusy(true);
    try {
      const p = await fetchPage(next);
      setEntries((prev) => [...(prev ?? []), ...p.entries]);
      setNext(p.nextCursor);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const period = g?.periods.find((p) => p.status === 'OPEN') ?? g?.periods[0];
  const context: ShellContext | undefined = g && {
    groupId,
    periodId: period?.id,
    groupName: g.name,
    schoolName: g.school,
    year: period?.year,
    links: groupLinks(groupId, period?.id, g.roles, 'bitacora'),
  };

  const days: { key: string; title: string; items: Entry[] }[] = [];
  for (const e of entries ?? []) {
    const k = dayKey(e.createdAt);
    if (days.at(-1)?.key !== k) days.push({ key: k, title: dayTitle(e.createdAt), items: [] });
    days.at(-1)!.items.push(e);
  }

  return (
    <AppShell title="Bitácora" context={context}>
      <p className="text-body-md text-on-surface-variant max-w-3xl">
        Registro de cada cambio en el curso: quién lo hizo, cuándo y qué cambió. Nadie puede editarlo ni borrarlo, ni siquiera el administrador.
      </p>

      <div className="flex flex-wrap gap-gutter-sm items-end">
        <label className="flex flex-col gap-1 min-w-[12rem]">
          <span className="text-label-sm text-on-surface">Tipo</span>
          <select aria-label="Filtrar por tipo" className={inputClass} value={category} onChange={(e) => setCategory(e.target.value as AuditCategory | '')}>
            <option value="">Todos los cambios</option>
            {(Object.entries(AUDIT_CATEGORIES) as [AuditCategory, string][]).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 min-w-[12rem]">
          <span className="text-label-sm text-on-surface">Quién</span>
          <select aria-label="Filtrar por persona" className={inputClass} value={actorId} onChange={(e) => setActorId(e.target.value)}>
            <option value="">Todas las personas</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>{who(p)}</option>
            ))}
          </select>
        </label>
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {!entries && !error && <p className="text-body-md text-on-surface-variant">Cargando…</p>}
      {entries?.length === 0 && <p className="text-body-md text-on-surface-variant">No hay registros con estos filtros.</p>}

      {days.map((d) => (
        <section key={d.key} aria-label={d.title} className="flex flex-col gap-gutter-sm">
          <h2 className="text-label-lg text-on-surface-variant">{d.title}</h2>
          <Card className="p-0! overflow-hidden">
            <ol className="divide-y divide-outline-variant/40">
              {d.items.map((e) => (
                <li key={e.id} className="px-gutter-md py-3 flex gap-gutter-md">
                  <span className="text-label-sm font-normal text-on-surface-variant tabular-nums w-12 shrink-0 pt-0.5">{time(e.createdAt)}</span>
                  <div className="min-w-0 flex-1 flex flex-col gap-1">
                    <p className="text-body-md text-on-surface">
                      <span className="font-medium">{who(e.actor)}</span> {e.label.charAt(0).toLowerCase() + e.label.slice(1)}
                      {e.subject && <span className="text-on-surface-variant">: {e.subject}</span>}
                    </p>
                    {e.details.length > 0 && (
                      <ul className="flex flex-wrap gap-1.5">
                        {e.details.map((t) => (
                          <li key={t} className="text-label-sm font-normal text-on-surface-variant bg-surface-container-low rounded-md px-2 py-0.5 break-words">{t}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                  {e.category && (
                    <span className={`hidden sm:inline self-start px-2 py-0.5 rounded-full text-label-sm whitespace-nowrap ${tone[e.category]}`}>{AUDIT_CATEGORIES[e.category]}</span>
                  )}
                </li>
              ))}
            </ol>
          </Card>
        </section>
      ))}

      {next && (
        <button type="button" onClick={more} disabled={busy} className={`${buttonSecondary} self-start`}>
          {busy ? 'Cargando…' : 'Ver registros anteriores'}
        </button>
      )}
    </AppShell>
  );
}
