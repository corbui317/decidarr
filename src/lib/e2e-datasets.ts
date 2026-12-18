/**
 * The named datasets the E2E fake Plex can serve (tests/e2e/fake-plex-datasets.ts), and the
 * guard for the dev-only switch between them. The switch exists only on a non-production
 * server started for E2E (E2E_MOCK_PLEX and E2E_TEST_RESET_SECRET set), never in a build.
 */
export const E2E_DATASETS = ['demo', 'worst', 'empty', 'one', 'huge'] as const;
export type E2eDataset = (typeof E2E_DATASETS)[number];

export const E2E_DATASET_LABELS: Record<E2eDataset, string> = {
  demo: 'Demo',
  worst: 'Worst case',
  empty: 'Empty',
  one: 'One',
  huge: '1,000 rows',
};

export function isE2eDataset(value: unknown): value is E2eDataset {
  return typeof value === 'string' && (E2E_DATASETS as readonly string[]).includes(value);
}

/** Whether this server may switch the fake Plex's dataset: an E2E dev server only. */
export function isE2eDatasetSwitchEnabled(): boolean {
  return (
    process.env.NODE_ENV !== 'production' &&
    process.env.E2E_MOCK_PLEX === 'true' &&
    Boolean(process.env.E2E_TEST_RESET_SECRET?.trim())
  );
}

/** Where the fake plex.tv answers dataset changes; only the E2E fake serves this path. */
export const E2E_DATASET_CONTROL_PATH = '/__e2e/dataset';
