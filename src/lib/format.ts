const numberFormat = new Intl.NumberFormat('en-US');
const pluralRules = new Intl.PluralRules('en-US');

/** Format a count with thousands separators, e.g. 1284 -> "1,284". */
export function formatNumber(value: number): string {
  return numberFormat.format(value);
}

/** The noun alone, by Intl.PluralRules: "item" for 1, "items" otherwise. */
export function pluralNoun(count: number, singular: string, plural = `${singular}s`): string {
  return pluralRules.select(count) === 'one' ? singular : plural;
}

/** Format a count with its noun, using Intl.PluralRules: "1 item", "1,000 items". */
export function formatCount(count: number, singular: string, plural = `${singular}s`): string {
  return `${formatNumber(count)} ${pluralNoun(count, singular, plural)}`;
}

/** Format a runtime in minutes as "45 min", "2h 5m" or "857h". */
export function formatRuntime(minutes: number): string {
  const total = Math.round(minutes);
  if (total < 60) return `${formatNumber(total)} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0 ? `${formatNumber(hours)}h` : `${formatNumber(hours)}h ${rest}m`;
}

/** Strip Plex's country prefix from a content rating for display: "de/FSK 16" -> "FSK 16". */
export function displayContentRating(rating: string): string {
  const slash = rating.indexOf('/');
  return slash > 0 && slash <= 3 ? rating.slice(slash + 1) : rating;
}

const relativeFormat = new Intl.RelativeTimeFormat('en-US', { numeric: 'always' });

/** Short relative time: "just now", "5m ago", "3h ago", "4d ago", then "2 weeks ago", "1 year ago". */
export function formatRelativeTime(dateStr: string, now: number = Date.now()): string {
  const diffMs = now - new Date(dateStr).getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  if (days < 30) return relativeFormat.format(-Math.floor(days / 7), 'week');
  if (days < 365) return relativeFormat.format(-Math.floor(days / 30), 'month');
  return relativeFormat.format(-Math.floor(days / 365), 'year');
}
