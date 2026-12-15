'use client';

import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AuthFrame } from '@/components/auth-frame';
import { Notice } from '@/components/ui';
import { api } from '@/lib/api';

function Verify() {
  const params = useSearchParams();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = params.get('token');
    if (!token) {
      setError('Enlace incompleto.');
      return;
    }
    api('/auth/verify', { method: 'POST', body: JSON.stringify({ token }) })
      .then(() => router.replace('/cursos'))
      .catch((e: Error) => setError(e.message));
  }, [params, router]);

  return error ? (
    <>
      <Notice tone="error">{error}</Notice>
      <Link href="/login" className="text-label-lg text-primary hover:underline text-center">Pedir un enlace nuevo</Link>
    </>
  ) : (
    <p className="text-body-md text-on-surface-variant text-center">Ingresando…</p>
  );
}

export default function VerifyPage() {
  return (
    <AuthFrame>
      <Suspense fallback={<p className="text-body-md text-on-surface-variant text-center">Ingresando…</p>}>
        <Verify />
      </Suspense>
    </AuthFrame>
  );
}
