import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, relative } from 'path';

const SRC = join(__dirname, '../../../src');
const STORE_DIR = 'lib/library/';
const MODEL_FILES = ['lib/models/LibraryCache.ts', 'lib/models/LibraryChunk.ts', 'lib/models/LibraryVisibility.ts'];

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return listFiles(full);
    return /\.tsx?$/.test(entry) ? [full] : [];
  });
}

/** A value (not type-only) import of a library storage model, or a raw query on its collection. */
const DIRECT_ACCESS = [
  /import\s+(?!type\b)[^;]*from\s+['"][^'"]*models\/Library(Cache|Chunk|Visibility)['"]/,
  /['"`](librarycaches|librarychunks|libraryvisibilities)['"`]/,
];

/** Criterion: no code outside the library item store reads the library cache directly. */
describe('library item store boundary', () => {
  it('lets only src/lib/library touch the library storage models and collections', () => {
    const offenders = listFiles(SRC)
      .map((file) => relative(SRC, file))
      .filter((file) => !file.startsWith(STORE_DIR) && !MODEL_FILES.includes(file))
      .filter((file) => {
        const content = readFileSync(join(SRC, file), 'utf8');
        return DIRECT_ACCESS.some((pattern) => pattern.test(content));
      });

    expect(offenders).toEqual([]);
  });

  it('gives routes and the Pool no way around the library access check', () => {
    const callers = [
      ...listFiles(join(SRC, 'app/api/library')),
      join(SRC, 'app/api/test/dataset/route.ts'),
      join(SRC, 'lib/selection/pool.ts'),
    ];
    const reading = /\b(getLibrarySections|getLibraryItems|getCollections|LibraryAccess)\b/;

    expect(callers.filter((file) => reading.test(readFileSync(file, 'utf8')))).toEqual([]);
  });

  it('keeps the Session module free of libraries', () => {
    expect(readFileSync(join(SRC, 'lib/request/session.ts'), 'utf8')).not.toMatch(/librar|section/i);
  });
});
