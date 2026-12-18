/** Why a Sign-in was refused (see GLOSSARY.md). */
export type SignInFailureCode =
  | 'NO_OWNED_SERVER'
  | 'NO_SERVER_ACCESS'
  | 'NOT_APPROVED'
  | 'SERVER_MISCONFIGURED'
  | 'AUTH_FAILED'
  | 'PLEX_UNAVAILABLE';

/** Every code a sign-in request (OAuth start or poll) can fail with. */
export type LoginErrorCode =
  | SignInFailureCode
  | 'PLEX_PIN_EXPIRED'
  | 'RATE_LIMITED'
  | 'MISSING_OAUTH_COOKIES'
  | 'INVALID_OAUTH_PIN'
  | 'INVALID_OAUTH_STATE'
  | 'SETUP_SECRET_REQUIRED'
  | 'INVALID_SETUP_SECRET'
  | 'LOGIN_FAILED';

/**
 * The reply every sign-in route (web and mobile) sends for each Sign-in failure code. Only
 * Plex unavailable says why; the rest stay vague so a refusal does not reveal which
 * accounts, servers or approvals exist.
 */
export const SIGN_IN_ERRORS: Record<SignInFailureCode, { message: string; status: number }> = {
  NO_OWNED_SERVER: { message: 'Authentication failed', status: 403 },
  NO_SERVER_ACCESS: { message: 'Authentication failed', status: 403 },
  NOT_APPROVED: { message: 'Authentication failed', status: 403 },
  SERVER_MISCONFIGURED: { message: 'Authentication failed', status: 503 },
  AUTH_FAILED: { message: 'Authentication failed', status: 401 },
  PLEX_UNAVAILABLE: {
    message: 'Plex.tv is unavailable. Login is temporarily blocked. Please try again later.',
    status: 503,
  },
};

export type SessionErrorCode = 'APP_NOT_CONFIGURED' | 'UNAUTHORIZED' | 'FORBIDDEN' | 'PLEX_SIGN_IN_REQUIRED';

/** Shown when a user's stored Plex server access token is missing, unreadable or refused. */
export const PLEX_SIGN_IN_REQUIRED_MESSAGE =
  'Your Plex access to this server has stopped working. Please sign in again.';

const SESSION_ERRORS: Record<SessionErrorCode, { message: string; status: number }> = {
  APP_NOT_CONFIGURED: { message: 'App not configured', status: 401 },
  UNAUTHORIZED: { message: 'Unauthorized', status: 401 },
  FORBIDDEN: { message: 'Forbidden', status: 403 },
  PLEX_SIGN_IN_REQUIRED: { message: PLEX_SIGN_IN_REQUIRED_MESSAGE, status: 401 },
};

/** Why a request has no usable session. Routes switch on `code`, never on the message. */
export class SessionError extends Error {
  readonly code: SessionErrorCode;
  readonly status: number;

  constructor(code: SessionErrorCode) {
    super(SESSION_ERRORS[code].message);
    this.name = 'SessionError';
    this.code = code;
    this.status = SESSION_ERRORS[code].status;
  }
}

export function isAuthError(error: unknown): error is SessionError {
  return error instanceof SessionError;
}

export function authErrorStatus(error: unknown): number {
  return isAuthError(error) ? error.status : 500;
}
