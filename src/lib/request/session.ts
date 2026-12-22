import { cookies } from 'next/headers';
import type { Types } from 'mongoose';
import { SessionError } from '@/lib/auth-errors';
import { createLogger } from '@/lib/logger';
import { extractBearerToken } from '@/lib/mobile-auth/context';
import {
  issueTokenPair,
  revokeAllRefreshTokensForUser,
  revokeRefreshToken,
  rotateRefreshToken,
  verifyAccessToken,
} from '@/lib/mobile-auth/tokens';
import { getOrCreateSettings } from '@/lib/models/Settings';
import { IUser, User } from '@/lib/models/User';
import { deriveKey } from '@/lib/secrets';
import { isSecureCookieEnabled } from '@/lib/security/cookie-options';
import { signSessionJwt, verifySessionJwt } from '@/lib/security/session-jwt';

/**
 * The Session module (see GLOSSARY.md): every way a Session is issued, resolved, refreshed and
 * ended goes through here, for the web cookie and the mobile bearer token alike.
 */

const logger = createLogger('Session');

export type CredentialOrigin = 'cookie' | 'bearer';

/**
 * Proof that a request comes from a specific Admin or Friend (see GLOSSARY.md).
 * The cookie and bearer adapters produce the same Session for the same user;
 * only `credential` says which one the request used.
 */
export interface Session {
  userId: Types.ObjectId;
  plexUserId: string;
  isAdmin: boolean;
  credential: CredentialOrigin;
  /** How this user reaches the configured Plex server: their per-server access token. Never send it to a client. */
  plex: { serverUrl: string; token: string };
  /** Unix timestamp (ms) when this session's underlying token expires. */
  expiresAt: number;
}

interface SessionPayload {
  sub: string;
  plexUserId: string;
  isAdmin: boolean;
  sessionVersion: number;
  /** Unix timestamp (ms) of the sign-in that started this session's absolute lifetime. Web only. */
  signedInAt?: number;
  exp: number; // Unix timestamp when session expires
}

const SESSION_COOKIE = 'decidarr_session';

/** A web Session cookie, and each sliding refresh of it, lasts this long. */
const WEB_SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

/** A web Session cannot be refreshed past this long after the Sign-in that started it. */
const WEB_SESSION_ABSOLUTE_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

/** Verifies the web session cookie. Throws SessionError when it is missing, invalid, or too old. */
async function readCookieSession(): Promise<SessionPayload> {
  const settings = await getOrCreateSettings();

  if (!settings.setupComplete) {
    throw new SessionError('APP_NOT_CONFIGURED');
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) {
    throw new SessionError('UNAUTHORIZED');
  }

  let payload: SessionPayload;
  try {
    payload = verifySessionJwt<SessionPayload>(token, deriveKey('web-session'));
  } catch {
    // Expired, tampered with, or signed before a DECIDARR_SECRET change.
    throw new SessionError('UNAUTHORIZED');
  }

  if (!payload.sub || payload.sessionVersion === undefined) {
    throw new SessionError('UNAUTHORIZED');
  }

  // A cookie issued before this check existed carries no signedInAt: sign that session out
  // once rather than guess when it began, the same way a DECIDARR_SECRET-rotation signs
  // sessions out once rather than trust a key that no longer applies.
  if (typeof payload.signedInAt !== 'number') {
    throw new SessionError('UNAUTHORIZED');
  }

  if (Date.now() - payload.signedInAt > WEB_SESSION_ABSOLUTE_LIFETIME_MS) {
    throw new SessionError('UNAUTHORIZED');
  }

  return payload;
}

/**
 * Loads the user behind a verified credential and checks the Session is still valid: user exists,
 * not revoked, user approved, Plex token readable.
 */
async function loadSession(
  payload: { sub: string; sessionVersion: number; exp: number },
  credential: CredentialOrigin
): Promise<Session> {
  const settings = await getOrCreateSettings();

  const user = await User.findById(payload.sub);
  if (!user) {
    logger.warn('Auth failed: user not found', { sub: payload.sub });
    throw new SessionError('UNAUTHORIZED');
  }

  if (user.sessionVersion !== payload.sessionVersion) {
    logger.warn('Auth failed: session revoked', { sub: payload.sub });
    throw new SessionError('UNAUTHORIZED');
  }

  if (!user.isApproved && !user.isAdmin) {
    logger.warn('Auth failed: user not approved', { sub: payload.sub });
    throw new SessionError('UNAUTHORIZED');
  }

  if (!settings.plexServerUrl) {
    throw new Error('Plex server URL not configured');
  }

  // No server token for the configured server (an upgrade whose exchange failed, a server move) or an
  // unreadable one: only a new sign-in helps.
  let plexToken: string | null;
  try {
    plexToken = user.getServerToken(settings.plexMachineId);
  } catch {
    plexToken = null;
  }
  if (!plexToken) {
    logger.warn('Auth failed: no usable Plex server token', { sub: payload.sub });
    throw new SessionError('PLEX_SIGN_IN_REQUIRED');
  }

  return {
    userId: user._id,
    plexUserId: user.plexUserId,
    isAdmin: user.isAdmin,
    credential,
    plex: { serverUrl: settings.plexServerUrl, token: plexToken },
    expiresAt: payload.exp * 1000, // Convert to milliseconds
  };
}

/**
 * Resolves the request's Session. A bearer token, when present, is the credential
 * and is never silently replaced by a cookie. Throws SessionError when there is no
 * valid, unrevoked session for an approved user.
 */
export async function resolveSession(request: Request): Promise<Session> {
  const bearer = extractBearerToken(request);
  if (bearer) {
    return loadSession(await verifyAccessToken(bearer), 'bearer');
  }
  return loadSession(await readCookieSession(), 'cookie');
}

/**
 * Issues (or reissues) the web session cookie. `signedInAt` carries forward the
 * original sign-in time across a sliding refresh; omit it only at an actual sign-in,
 * where it defaults to now and starts this session's 30-day absolute lifetime.
 * Returns when the cookie expires (ms).
 * Sign-in itself never issues a Session: the web poll route calls this on success.
 */
export async function issueSessionCookie(user: IUser, signedInAt: number = Date.now()): Promise<number> {
  const token = signSessionJwt(
    {
      sub: user._id.toString(),
      plexUserId: user.plexUserId,
      isAdmin: user.isAdmin,
      sessionVersion: user.sessionVersion,
      signedInAt,
    },
    deriveKey('web-session'),
    { expiresIn: WEB_SESSION_MAX_AGE_SECONDS }
  );

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isSecureCookieEnabled(),
    sameSite: 'lax',
    maxAge: WEB_SESSION_MAX_AGE_SECONDS,
    path: '/',
  });
  return Date.now() + WEB_SESSION_MAX_AGE_SECONDS * 1000;
}

/**
 * Slides the web cookie of an already resolved Session, keeping the time of the Sign-in that
 * started it so sliding never outruns the absolute lifetime. Returns when the cookie expires (ms).
 */
export async function refreshWebSession(user: IUser): Promise<number> {
  const { signedInAt } = await readCookieSession();
  return issueSessionCookie(user, signedInAt);
}

export { issueTokenPair as issueMobileSession, rotateRefreshToken as refreshMobileSession };

/** Who holds the request's credential, as far as ending their Session needs to know. */
export interface SessionIdentity {
  userId: Types.ObjectId;
  credential: CredentialOrigin;
  /** Mobile only: the device the bearer token was issued to. */
  deviceId?: string;
}

/**
 * Who is signing out: the credential's signature, lifetime and session version, without the
 * live Plex token a full Session needs, which has no say in whether a Session must end.
 * Null means there is nothing to end. Only a SessionError counts as that; any other failure
 * propagates, or it could report a sign-out that ended nothing.
 */
export async function identifySession(request: Request): Promise<SessionIdentity | null> {
  const bearer = extractBearerToken(request);
  let payload: { sub: string; sessionVersion: number; deviceId?: string };
  try {
    payload = bearer ? await verifyAccessToken(bearer) : await readCookieSession();
  } catch (error) {
    if (error instanceof SessionError) {
      return null;
    }
    throw error;
  }

  const user = await User.findById(payload.sub);
  if (!user || user.sessionVersion !== payload.sessionVersion) {
    return null;
  }
  return { userId: user._id, credential: bearer ? 'bearer' : 'cookie', deviceId: payload.deviceId };
}

/**
 * Ends the current web Session. Raising the session version is what ends it: every token signed
 * for this user so far, the request's own included, fails its next verification. Clearing the
 * cookie alone would leave a copy captured earlier working. Mobile refresh tokens are left alone.
 */
export async function endSession(identity: SessionIdentity | null): Promise<void> {
  if (identity) {
    await User.findByIdAndUpdate(identity.userId, { $inc: { sessionVersion: 1 } });
  }
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
}

/**
 * Ends one device's mobile Session: the given refresh token, or, without one, every token of the
 * device the bearer belongs to. A given refresh token is revoked first and needs no lookup, so
 * nothing about the bearer can keep it alive. Returns the bearer's device id when it names one.
 */
export async function endMobileSession(request: Request, refreshToken?: string): Promise<string | undefined> {
  const bearer = extractBearerToken(request);
  if (refreshToken) {
    await revokeRefreshToken(refreshToken);
    // Only for the log line, so an invalid bearer is not a failed sign-out.
    return bearer ? (await verifyAccessToken(bearer).catch(() => undefined))?.deviceId : undefined;
  }
  const identity = bearer ? await identifySession(request) : null;
  await revokeRefreshToken(undefined, identity?.userId, identity?.deviceId);
  return identity?.deviceId;
}

/**
 * Ends every Session of a user, web and mobile, and saves the user with whatever else the caller
 * changed. The save comes first on purpose: an in-flight mobile rotation that already read this
 * user as approved could otherwise mint a fresh refresh token after the revoke has scanned the
 * collection.
 */
export async function endAllSessions(user: IUser): Promise<void> {
  user.sessionVersion += 1;
  await user.save();
  await revokeAllRefreshTokensForUser(user._id);
}
