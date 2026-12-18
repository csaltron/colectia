import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloudLogger } from './cloud-logger.js';

function capture() {
  const out: string[] = [];
  const err: string[] = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((s) => (out.push(String(s)), true));
  vi.spyOn(process.stderr, 'write').mockImplementation((s) => (err.push(String(s)), true));
  return { out, err };
}

describe('CloudLogger', () => {
  afterEach(() => vi.restoreAllMocks());

  it('escribe INFO como JSON en stdout', () => {
    const { out } = capture();
    new CloudLogger().log('hola', 'Ctx');
    expect(JSON.parse(out[0])).toEqual({ severity: 'INFO', message: 'hola', context: 'Ctx' });
  });

  it('pone la traza en message para que Error Reporting la tome', () => {
    const { err } = capture();
    const stack = new Error('falló').stack!;
    new CloudLogger().error('falló', stack, 'ExceptionsHandler');
    const line = JSON.parse(err[0]);
    expect(line.severity).toBe('ERROR');
    expect(line.message).toBe(stack);
    expect(line.context).toBe('ExceptionsHandler');
    expect(line.serviceContext.service).toBeTruthy();
  });

  it('acepta un Error directo, también vía Logger de Nest', () => {
    const { err } = capture();
    Logger.overrideLogger(new CloudLogger());
    new Logger('Process').error(new Error('rechazo'));
    const line = JSON.parse(err[0]);
    expect(line.message).toMatch(/^Error: rechazo\n\s+at /);
    expect(line.context).toBe('Process');
  });
});
