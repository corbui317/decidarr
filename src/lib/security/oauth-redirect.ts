/**
 * The URL Plex sends the browser back to after sign-in, or undefined when no public
 * address is configured. It comes only from the Admin's setting, never from the request:
 * a forged Host header has nothing to change, and the standalone server's own request
 * address is its bind address rather than the public one.
 */
export function resolveOAuthForwardUrl(): string | undefined {
  const origin = configuredAppOrigin();
  return origin ? `${origin}/` : undefined;
}

/** The canonical origin from APP_URL (or NEXTAUTH_URL), or undefined when unset or not a web address. */
export function configuredAppOrigin(): string | undefined {
  const appUrl = process.env.APP_URL?.trim() || process.env.NEXTAUTH_URL?.trim();
  if (!appUrl) return undefined;
  try {
    const url = new URL(appUrl);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : undefined;
  } catch {
    return undefined;
  }
}
