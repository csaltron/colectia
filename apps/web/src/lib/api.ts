import { LEGAL_ACCEPTANCE_REQUIRED } from '@colectia/domain';

/** La web llama a la API por su propio origen (/api), ver app/api/[...path]/route.ts. */
export const API_URL = '/api';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/**
 * Si faltan textos legales por aceptar, lleva a /autorizacion y vuelve después a esta página.
 * La promesa no termina, para no mostrar un error mientras el navegador cambia de página.
 */
async function redirectIfAcceptanceRequired(res: Response, body: { code?: string }): Promise<void> {
  if (res.status !== 403 || body.code !== LEGAL_ACCEPTANCE_REQUIRED) return;
  const { pathname, search } = window.location;
  window.location.replace(`/autorizacion?volver=${encodeURIComponent(pathname + search)}`);
  await new Promise(() => undefined);
}

/** Llama a la API con la cookie de sesión. La web nunca toca la base de datos. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...init.headers },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    await redirectIfAcceptanceRequired(res, body);
    const detail = Array.isArray(body.issues) && body.issues[0]?.message;
    throw new ApiError(res.status, detail || body.message || 'Error inesperado');
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** Sube un archivo como multipart (campo "file"). */
export async function uploadFile<T>(path: string, file: File): Promise<T> {
  const body = new FormData();
  body.append('file', file);
  const res = await fetch(`${API_URL}${path}`, { method: 'POST', body, credentials: 'include' });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    await redirectIfAcceptanceRequired(res, data);
    throw new ApiError(res.status, data.message ?? 'No se pudo subir el archivo');
  }
  return res.json() as Promise<T>;
}

/** Envía un formulario multipart completo (archivo y campos). */
export async function postForm<T>(path: string, body: FormData): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { method: 'POST', body, credentials: 'include' });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    await redirectIfAcceptanceRequired(res, data);
    const detail = Array.isArray(data.issues) && data.issues[0]?.message;
    throw new ApiError(res.status, detail || data.message || 'No se pudo enviar el formulario');
  }
  return res.json() as Promise<T>;
}
