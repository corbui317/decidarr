'use client';

import { useEffect, useState } from 'react';
import { E2E_DATASETS, E2E_DATASET_LABELS, isE2eDataset, type E2eDataset } from '@/lib/e2e-datasets';

/** The dataset this tab last switched the fake Plex to, so a reload does not switch it again. */
const APPLIED_KEY = 'decidarr:e2e-dataset';

function datasetFromUrl(): E2eDataset {
  const requested = new URLSearchParams(window.location.search).get('data');
  return isE2eDataset(requested) ? requested : 'demo';
}

async function applyDataset(dataset: E2eDataset): Promise<void> {
  const response = await fetch('/api/test/dataset', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ dataset }),
  });
  if (!response.ok) throw new Error(`Switching to ${dataset} failed (HTTP ${response.status})`);
  sessionStorage.setItem(APPLIED_KEY, dataset);
}

/** Reloads with `?data=<dataset>` (none for demo), so every panel fetches the new data. */
function reloadWith(dataset: E2eDataset) {
  const url = new URL(window.location.href);
  if (dataset === 'demo') url.searchParams.delete('data');
  else url.searchParams.set('data', dataset);
  window.location.replace(url.toString());
}

/**
 * Dev-only chrome, rendered only on an E2E dev server (see src/app/dashboard/layout.tsx):
 * switches the fake Plex between the named datasets. The choice lives in the URL (?data=worst),
 * so a reload keeps it. Not part of the design under test, so it stays plain.
 */
export default function DevDataToggle() {
  const [active, setActive] = useState<E2eDataset | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fromUrl = datasetFromUrl();
    setActive(fromUrl);
    const applied = sessionStorage.getItem(APPLIED_KEY) ?? 'demo';
    if (applied === fromUrl) return;
    setBusy(true);
    applyDataset(fromUrl)
      .then(() => window.location.reload())
      .catch((err: Error) => {
        setError(err.message);
        setBusy(false);
      });
  }, []);

  const choose = (dataset: E2eDataset) => {
    if (busy || dataset === active) return;
    setBusy(true);
    setError(null);
    setActive(dataset);
    applyDataset(dataset)
      .then(() => reloadWith(dataset))
      .catch((err: Error) => {
        setError(err.message);
        setBusy(false);
      });
  };

  if (!active) return null;

  return (
    <div
      data-dev-data-toggle
      style={{
        position: 'fixed',
        left: '50%',
        bottom: 'var(--dev-toggle-bottom, 12px)',
        transform: 'translateX(-50%)',
        zIndex: 2147483647,
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: 12,
        lineHeight: '16px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 4,
      }}
    >
      {error && (
        <div role="alert" style={{ background: '#fff', color: '#b91c1c', padding: '2px 8px', borderRadius: 6 }}>
          {error}
        </div>
      )}
      <div
        role="radiogroup"
        aria-label="Dev data"
        style={{
          display: 'flex',
          gap: 2,
          padding: 2,
          background: '#e5e7eb',
          borderRadius: 8,
          boxShadow: '0 1px 3px rgba(0,0,0,0.3)',
          opacity: busy ? 0.6 : 1,
        }}
      >
        {E2E_DATASETS.map((dataset) => (
          <button
            key={dataset}
            type="button"
            role="radio"
            aria-checked={dataset === active}
            disabled={busy}
            onClick={() => choose(dataset)}
            style={{
              border: 0,
              borderRadius: 6,
              padding: '4px 8px',
              whiteSpace: 'nowrap',
              cursor: busy ? 'default' : 'pointer',
              background: dataset === active ? '#fff' : 'transparent',
              color: '#111827',
              fontWeight: dataset === active ? 600 : 400,
              boxShadow: dataset === active ? '0 1px 2px rgba(0,0,0,0.15)' : 'none',
            }}
          >
            {E2E_DATASET_LABELS[dataset]}
          </button>
        ))}
      </div>
    </div>
  );
}
