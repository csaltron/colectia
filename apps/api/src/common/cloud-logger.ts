import type { LoggerService } from '@nestjs/common';

type Severity = 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL';

/**
 * Logger de una línea JSON por evento, en el formato que lee Cloud Logging.
 * Los errores con traza llevan la traza en `message`: así Error Reporting los agrupa y
 * avisa sin instalar nada de terceros (formato: docs.cloud.google.com/error-reporting/docs/formatting-error-messages).
 * Se activa en Cloud Run (K_SERVICE) o con LOG_FORMAT=json.
 */
export class CloudLogger implements LoggerService {
  log(message: unknown, ...rest: unknown[]) { this.write('INFO', message, rest); }
  warn(message: unknown, ...rest: unknown[]) { this.write('WARNING', message, rest); }
  debug(message: unknown, ...rest: unknown[]) { this.write('DEBUG', message, rest); }
  verbose(message: unknown, ...rest: unknown[]) { this.write('DEBUG', message, rest); }
  fatal(message: unknown, ...rest: unknown[]) { this.write('CRITICAL', message, rest); }

  /** Nest llama error(mensaje, traza?, contexto?) o error(Error, contexto?). */
  error(message: unknown, ...rest: unknown[]) {
    let stack: string | undefined;
    if (message instanceof Error) stack = message.stack;
    else if (typeof rest[0] === 'string' && /\n\s+at /.test(rest[0])) stack = rest.shift() as string;
    this.write('ERROR', message, rest, stack);
  }

  private write(severity: Severity, message: unknown, rest: unknown[], stack?: string) {
    const context = typeof rest.at(-1) === 'string' ? (rest.at(-1) as string) : undefined;
    const text = message instanceof Error ? message.message : typeof message === 'string' ? message : JSON.stringify(message);
    const line: Record<string, unknown> = { severity, message: stack ?? text, context };
    if (severity === 'ERROR' || severity === 'CRITICAL') {
      line.serviceContext = { service: process.env.K_SERVICE ?? 'colectia-api', version: process.env.K_REVISION ?? process.env.APP_VERSION };
    }
    const out = JSON.stringify(line) + '\n';
    if (severity === 'ERROR' || severity === 'CRITICAL') process.stderr.write(out);
    else process.stdout.write(out);
  }
}

export function useJsonLogs(): boolean {
  return process.env.LOG_FORMAT === 'json' || (!!process.env.K_SERVICE && process.env.LOG_FORMAT !== 'text');
}
