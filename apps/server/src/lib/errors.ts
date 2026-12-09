/** Fachlicher Fehler mit HTTP-Status und einer Meldung, die man der Person zeigen kann. */
export class AppError extends Error {
  constructor(
    public readonly status: 400 | 403 | 404 | 409 | 410 | 413 | 422 | 429 | 503,
    message: string,
    /** Zusätzliche Angaben für die Oberfläche (stehen neben `error` in der Antwort) */
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new AppError(404, `${what} nicht gefunden`);
export const conflict = (message: string) => new AppError(409, message);
