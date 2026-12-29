'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { LEGAL_DOCUMENT_KEYS, PRIVACY_POLICY_VERSION, RoleLabel, TERMS_VERSION, type LegalDocument, type Role } from '@colectia/domain';
import { AuthFrame } from '@/components/auth-frame';
import { LegalChecks } from '@/components/legal-checks';
import { buttonPrimary, Field, inputClass, Notice } from '@/components/ui';
import { api } from '@/lib/api';

interface Preview {
  email: string;
  role: Role;
  groupName: string;
  schoolName: string;
  invitedBy: string | null;
}

function Accept() {
  const token = useSearchParams().get('token') ?? '';
  const router = useRouter();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(token ? null : 'Enlace incompleto.');
  const [name, setName] = useState('');
  const [checked, setChecked] = useState<LegalDocument[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) return;
    api<Preview>(`/invitations/preview?token=${encodeURIComponent(token)}`).then(setPreview).catch((e: Error) => setError(e.message));
  }, [token]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/invitations/accept', { method: 'POST', body: JSON.stringify({ token, name, accepted: { privacy: PRIVACY_POLICY_VERSION, terms: TERMS_VERSION } }) });
      router.replace('/cursos');
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  if (!preview) return error ? <Notice tone="error">{error}</Notice> : <p className="text-body-md text-on-surface-variant text-center">Cargando invitación…</p>;

  return (
    <form onSubmit={submit} className="flex flex-col gap-gutter-md">
      <div className="rounded-md bg-primary-container/30 border border-primary/30 p-3 text-body-md text-on-surface">
        Te invitaron a <strong>{preview.groupName}</strong> ({preview.schoolName}) como <strong>{RoleLabel[preview.role]}</strong>, con el correo {preview.email}.
        {preview.invitedBy && <p className="mt-2">Te invita {preview.invitedBy}. Si no conoces a esa persona, no aceptes.</p>}
      </div>
      <Field label="Tu nombre">
        <input required minLength={2} placeholder="María Soto" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
      </Field>
      <LegalChecks documents={LEGAL_DOCUMENT_KEYS} checked={checked} onChange={setChecked} />
      {error && <Notice tone="error">{error}</Notice>}
      <button disabled={busy || checked.length < LEGAL_DOCUMENT_KEYS.length} className={`${buttonPrimary} w-full`}>{busy ? 'Uniéndote…' : 'Unirme al curso'}</button>
    </form>
  );
}

export default function InvitationPage() {
  return (
    <AuthFrame>
      <Suspense fallback={<p className="text-body-md text-on-surface-variant text-center">Cargando invitación…</p>}>
        <Accept />
      </Suspense>
    </AuthFrame>
  );
}
