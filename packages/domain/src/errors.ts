export type DomainErrorCode =
  | 'PERIOD_CLOSED'
  | 'ALREADY_VOIDED'
  | 'VOID_REASON_REQUIRED'
  | 'OVERPAYMENT'
  | 'CONTRIBUTION_NOT_PAYABLE'
  | 'FORBIDDEN'
  | 'DATE_OUTSIDE_PERIOD'
  | 'ALLOCATION_MISMATCH'
  | 'CONTRIBUTION_HAS_PAYMENTS'
  | 'CONTRIBUTION_HAS_REPORTS'
  | 'CONFIRMATION_MISMATCH';

export class DomainError extends Error {
  constructor(
    public readonly code: DomainErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}
