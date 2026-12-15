'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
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

  return error ? <p className="text-red-600">{error}</p> : <p>Ingresando…</p>;
}

export default function VerifyPage() {
  return (
    <Suspense fallback={<p>Ingresando…</p>}>
      <Verify />
    </Suspense>
  );
}
