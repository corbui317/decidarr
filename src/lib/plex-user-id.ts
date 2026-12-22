/**
 * Whether `plexUserId` is an id plex.tv issued, which is always digits. Anything else is
 * the stand-in an upgraded single-user install gives its Admin until their first Sign-in.
 */
export function isRealPlexUserId(plexUserId: string): boolean {
  return /^\d+$/.test(plexUserId);
}
