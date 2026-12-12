/**
 * Errors the API returns on purpose. The client gets `{ error: code, reqId, ...extra }`;
 * the message stays in the server log.
 */
export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message?: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message ?? code);
    this.name = 'HttpError';
  }
}

export const unauthorized = (msg = 'missing or invalid login') => new HttpError(401, 'unauthorized', msg);
export const forbidden = (code = 'forbidden', msg?: string) => new HttpError(403, code, msg);
export const notConfigured = (what: string) => new HttpError(503, 'not_configured', `${what} is not configured`);
