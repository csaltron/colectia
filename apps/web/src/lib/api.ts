/** La web llama a la API por su propio origen (/api), ver app/api/[...path]/route.ts. */
export const API_URL = '/api';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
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
    throw new ApiError(res.status, data.message ?? 'No se pudo subir el archivo');
  }
  return res.json() as Promise<T>;
}

/** Envía un formulario multipart completo (archivo y campos). */
export async function postForm<T>(path: string, body: FormData): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { method: 'POST', body, credentials: 'include' });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const detail = Array.isArray(data.issues) && data.issues[0]?.message;
    throw new ApiError(res.status, detail || data.message || 'No se pudo enviar el formulario');
  }
  return res.json() as Promise<T>;
}
