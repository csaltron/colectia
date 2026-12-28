import type { INestApplication } from '@nestjs/common';
import { PRIVACY_POLICY_VERSION, TERMS_VERSION } from '@colectia/domain';
import request from 'supertest';

export const CURRENT_LEGAL = { privacy: PRIVACY_POLICY_VERSION, terms: TERMS_VERSION };

/** Deja la cuenta con los textos vigentes aceptados y devuelve la misma cookie. */
export async function acceptLegal(app: INestApplication, cookie: string): Promise<string> {
  await request(app.getHttpServer()).post('/auth/me/legal').set('Cookie', cookie).send(CURRENT_LEGAL).expect(204);
  return cookie;
}
