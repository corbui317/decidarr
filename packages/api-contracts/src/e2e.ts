import { z } from 'zod';

/** The named datasets the E2E fake Plex can serve; only an E2E dev server switches between them. */
export const E2E_DATASETS = ['demo', 'worst', 'empty', 'one', 'huge'] as const;
export type E2eDataset = (typeof E2E_DATASETS)[number];

/** Body of the dev-only POST /api/test/dataset. */
export const e2eDatasetBodySchema = z.object({ dataset: z.enum(E2E_DATASETS) });
export type E2eDatasetBody = z.infer<typeof e2eDatasetBodySchema>;
