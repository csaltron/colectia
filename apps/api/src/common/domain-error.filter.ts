import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common';
import { DomainError, InvalidAmountError } from '@colectia/domain';
import type { Response } from 'express';

/** Traduce errores de reglas de negocio a respuestas HTTP. */
@Catch(DomainError, InvalidAmountError)
export class DomainErrorFilter implements ExceptionFilter {
  catch(error: DomainError | InvalidAmountError, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const code = error instanceof DomainError ? error.code : 'INVALID_AMOUNT';
    const status = code === 'FORBIDDEN' ? 403 : 422;
    res.status(status).json({ code, message: error.message });
  }
}
