import type { NextRequest } from 'next/server';
import { audienceFor, getIdentityToken, identityTokenEnabled } from '@/lib/id-token';

/**
 * Proxy same-origin hacia la API. Así la cookie de sesión es de primera parte en
 * cualquier dominio (incluido *.run.app) y el navegador nunca habla con la API directo.
 * API_INTERNAL_URL se lee en tiempo de ejecución, no de compilación.
 */
const HOP_BY_HOP = ['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'host', 'content-length'];
/** El navegador no decide la identidad con que la web llama a la API. */
const CLIENT_FORBIDDEN = ['x-serverless-authorization'];

async function proxy(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const base = process.env.API_INTERNAL_URL ?? 'http://localhost:3000';
  const target = new URL(`${base.replace(/\/$/, '')}/${path.map(encodeURIComponent).join('/')}`);
  target.search = req.nextUrl.search;

  const headers = new Headers(req.headers);
  for (const h of [...HOP_BY_HOP, ...CLIENT_FORBIDDEN]) headers.delete(h);
  // API privada (Cloud Run con --no-allow-unauthenticated): Cloud Run revisa este
  // encabezado y no Authorization, que queda libre para la app.
  if (identityTokenEnabled()) {
    try {
      headers.set('x-serverless-authorization', `Bearer ${await getIdentityToken(audienceFor(base))}`);
    } catch (e) {
      console.error(JSON.stringify({ severity: 'ERROR', message: `No se obtuvo el token de identidad para la API: ${e instanceof Error ? e.stack : String(e)}` }));
      return Response.json({ message: 'Servicio no disponible. Intenta en unos minutos.' }, { status: 503 });
    }
  }
  // Cloud Run agrega la IP real del cliente al final de X-Forwarded-For; se reenvía solo esa.
  const forwarded = req.headers.get('x-forwarded-for')?.split(',').pop()?.trim();
  if (forwarded) headers.set('x-forwarded-for', forwarded);
  else headers.delete('x-forwarded-for');

  const hasBody = !['GET', 'HEAD'].includes(req.method);
  const res = await fetch(target, {
    method: req.method,
    headers,
    body: hasBody ? req.body : undefined,
    redirect: 'manual',
    cache: 'no-store',
    ...(hasBody ? { duplex: 'half' } : {}),
  } as RequestInit);

  const out = new Headers(res.headers);
  for (const h of HOP_BY_HOP) out.delete(h);
  out.delete('content-encoding');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
}

export { proxy as GET, proxy as POST, proxy as PUT, proxy as PATCH, proxy as DELETE };
