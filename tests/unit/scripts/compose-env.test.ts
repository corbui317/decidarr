import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const read = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf-8');

describe('Docker Compose settings', () => {
  const compose = read('docker-compose.yml');
  const table = read('README.md').split('### Environment Variables')[1].split('**Important**')[0];
  const documented = [...table.matchAll(/^\| `(\w+)` \|/gm)].map((match) => match[1]);

  it.each(documented)('takes %s from the environment file', (name) => {
    expect(compose).toContain('${' + name);
  });

  it('keeps level info and secure cookies when neither is set', () => {
    expect(compose).toContain('LOG_LEVEL=${LOG_LEVEL:-info}');
    expect(compose).toContain('SECURE_COOKIES=${SECURE_COOKIES:-true}');
  });

  it('ships an example environment file with secure cookies on', () => {
    expect(read('.env.example')).toMatch(/^SECURE_COOKIES=true$/m);
  });
});
