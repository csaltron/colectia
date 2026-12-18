/**
 * Token de identidad de Google para llamar a la API privada de Cloud Run
 * (docs.cloud.google.com/run/docs/authenticating/service-to-service).
 * Solo funciona dentro de Cloud Run: lo entrega el servidor de metadatos con la cuenta
 * de servicio de la web, que es la única con permiso de invocar la API.
 * Se activa con API_IDENTITY_TOKEN=true. En Render/Vercel o en local queda apagado.
 */
const METADATA_URL = 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity';
/** Margen para renovar antes de que venza (los tokens duran ~1 hora). */
const RENEW_MARGIN_MS = 5 * 60 * 1000;

let cached: { audience: string; token: string; expiresAt: number } | null = null;
let inflight: Promise<string> | null = null;

export function identityTokenEnabled(): boolean {
  return process.env.API_IDENTITY_TOKEN === 'true';
}

/** El aud debe ser la URL *.run.app del servicio; los dominios propios no sirven como aud. */
export function audienceFor(apiUrl: string): string {
  return new URL(apiUrl).origin;
}

export function tokenExpiry(token: string): number {
  const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as { exp?: number };
  if (!payload.exp) throw new Error('El token de identidad no trae exp');
  return payload.exp * 1000;
}

export async function getIdentityToken(audience: string, fetchImpl: typeof fetch = fetch, now = Date.now()): Promise<string> {
  if (cached && cached.audience === audience && cached.expiresAt - RENEW_MARGIN_MS > now) return cached.token;
  inflight ??= (async () => {
    try {
      const res = await fetchImpl(`${METADATA_URL}?audience=${encodeURIComponent(audience)}`, {
        headers: { 'Metadata-Flavor': 'Google' },
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`Servidor de metadatos respondió ${res.status}`);
      const token = (await res.text()).trim();
      cached = { audience, token, expiresAt: tokenExpiry(token) };
      return token;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** Solo para pruebas. */
export function resetIdentityTokenCache() {
  cached = null;
  inflight = null;
}
