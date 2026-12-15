import { createHash, randomBytes } from 'node:crypto';

export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/** En base de datos solo se guarda el hash; un dump no permite iniciar sesión. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
