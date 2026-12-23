import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(path.join(process.cwd(), 'src/app/globals.css'), 'utf8');

function tokens(theme: string): Record<string, string> {
  const block = css.match(new RegExp(`\\[data-theme="${theme}"\\] \\{([^}]*)\\}`))?.[1] ?? '';
  return Object.fromEntries(
    [...block.matchAll(/--decidarr-([\w-]+): (#[0-9a-f]{6});/g)].map(([, name, hex]) => [name, hex])
  );
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const TEXT = ['text', 'text-muted', 'primary', 'success', 'error', 'warning'];
const BACKGROUNDS = ['dark', 'secondary', 'surface', 'well'];
const PAIRS = [
  ...TEXT.flatMap((text) => BACKGROUNDS.map((background) => [text, background])),
  ['on-primary', 'primary'],
  ['on-primary', 'accent'],
  ['on-spin', 'spin'],
];

describe.each(['dark', 'light', 'vegas', 'macao', 'poker'])('the %s theme', (theme) => {
  it('keeps every text color readable on every background (WCAG AA, 4.5:1)', () => {
    const color = tokens(theme);
    const failures = PAIRS.filter(([text, background]) => !(contrast(color[text], color[background]) >= 4.5));
    expect(failures).toEqual([]);
  });
});
