import { describe, expect, it } from 'vitest';
import {
  displayContentRating,
  formatCount,
  formatNumber,
  formatRelativeTime,
  formatRuntime,
  pluralNoun,
} from '@/lib/format';

describe('format', () => {
  it('pluralizes with Intl.PluralRules', () => {
    expect(pluralNoun(1, 'item')).toBe('item');
    expect(pluralNoun(0, 'item')).toBe('items');
    expect(formatCount(1, 'season')).toBe('1 season');
    expect(formatCount(2, 'season')).toBe('2 seasons');
    expect(formatCount(1000, 'item')).toBe('1,000 items');
    expect(formatCount(1, 'library', 'libraries')).toBe('1 library');
    expect(formatCount(3, 'library', 'libraries')).toBe('3 libraries');
  });

  it('separates thousands', () => {
    expect(formatNumber(1284)).toBe('1,284');
  });

  it('formats runtimes as hours and minutes', () => {
    expect(formatRuntime(45)).toBe('45 min');
    expect(formatRuntime(125)).toBe('2h 5m');
    expect(formatRuntime(120)).toBe('2h');
    expect(formatRuntime(51420)).toBe('857h');
  });

  it('strips the country prefix from content ratings', () => {
    expect(displayContentRating('de/FSK 16')).toBe('FSK 16');
    expect(displayContentRating('jp/G')).toBe('G');
    expect(displayContentRating('PG-13')).toBe('PG-13');
  });

  it('formats relative times through weeks, months and years', () => {
    const now = Date.parse('2026-06-01T12:00:00Z');
    const ago = (days: number, extraMs = 0) => new Date(now - days * 86400000 - extraMs).toISOString();
    expect(formatRelativeTime(ago(0), now)).toBe('just now');
    expect(formatRelativeTime(ago(0, 5 * 60000), now)).toBe('5m ago');
    expect(formatRelativeTime(ago(3), now)).toBe('3d ago');
    expect(formatRelativeTime(ago(14), now)).toBe('2 weeks ago');
    expect(formatRelativeTime(ago(60), now)).toBe('2 months ago');
    expect(formatRelativeTime(ago(400), now)).toBe('1 year ago');
    expect(formatRelativeTime(ago(1095), now)).toBe('3 years ago');
  });
});
