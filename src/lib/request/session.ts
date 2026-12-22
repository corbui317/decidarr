import { cookies } from 'next/headers';
import type { Types } from 'mongoose';
import { AuthContext, SESSION_COOKIE, authContextForSession, readCookieSession } from '@/lib/auth';
import type { IUser } from '@/lib/models/User';
import { deriveKey } from '@/lib/secrets';
import { isSecureCookieEnabled } from '@/lib/security/cookie-options';
import { signSessionJwt } from '@/lib/security/session-jwt';
import { extractBearerToken } from '@/lib/mobile-auth/context';
import { verifyAccessToken } from '@/lib/mobile-auth/tokens';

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

function toSession(ctx: AuthContext, credential: CredentialOrigin): Session {
  return {
    userId: ctx.user._id,
    plexUserId: ctx.user.plexUserId,
    isAdmin: ctx.isAdmin,
    credential,
    plex: { serverUrl: ctx.plexServerUrl, token: ctx.plexToken },
    expiresAt: ctx.expiresAt,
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
    const payload = await verifyAccessToken(bearer);
    return toSession(await authContextForSession(payload), 'bearer');
  }
  return toSession(await authContextForSession(await readCookieSession()), 'cookie');
}

const SESSION_MAX_AGE = 7 * 24 * 60 * 60;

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
    { expiresIn: '7d' }
  );

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isSecureCookieEnabled(),
    sameSite: 'lax',
    maxAge: SESSION_MAX_AGE,
    path: '/',
  });
  return Date.now() + SESSION_MAX_AGE * 1000;
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
}
