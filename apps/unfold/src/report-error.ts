/** A refusal of a posted report, or of something done to one, answered with its HTTP status and code. */
export class ReportError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
