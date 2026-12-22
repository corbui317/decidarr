'use client';

import { useState, useEffect, useMemo } from 'react';
import { selectionApi } from '@/lib/api';
import { Filters, PoolCountResult, type MediaType } from '@decidarr/api-contracts';

export interface UsePoolCountResult {
  poolCount: number | null;
  totalItems: number;
  emptyReason: string | null;
  dataStats: PoolCountResult['dataStats'] | null;
  overseerrWarning: string | null;
  loadingPoolCount: boolean;
}

export function usePoolCount(
  selectedLibraries: string[],
  mediaType: MediaType,
  filters: Filters
): UsePoolCountResult {
  const [poolCount, setPoolCount] = useState<number | null>(null);
  const [totalItems, setTotalItems] = useState(0);
  const [emptyReason, setEmptyReason] = useState<string | null>(null);
  const [dataStats, setDataStats] = useState<PoolCountResult['dataStats'] | null>(null);
  const [overseerrWarning, setOverseerrWarning] = useState<string | null>(null);

  // Loading is derived during render, so it holds from the very render in which the inputs change:
  // a Spin button that is enabled and then disabled swallows a press that lands on the change.
  const inputs = useMemo(
    () => ({ libraryIds: selectedLibraries, mediaType, filters }),
    [selectedLibraries, mediaType, filters]
  );
  const [countedInputs, setCountedInputs] = useState<typeof inputs | null>(null);
  const loadingPoolCount = inputs.libraryIds.length > 0 && countedInputs !== inputs;

  useEffect(() => {
    if (inputs.libraryIds.length === 0) {
      setCountedInputs(null);
      setPoolCount(null);
      setTotalItems(0);
      setEmptyReason(null);
      setDataStats(null);
      setOverseerrWarning(null);
      return;
    }

    const controller = new AbortController();
    const fetchPoolCount = async () => {
      try {
        const data = await selectionApi.getPoolCount(inputs, controller.signal);
        if (controller.signal.aborted) return;
        setPoolCount(data.matchingItems);
        setTotalItems(data.totalItems);
        setEmptyReason(data.emptyReason);
        setDataStats(data.dataStats);
        setOverseerrWarning(data.overseerrWarning ?? null);
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error('Failed to fetch pool count:', err);
        setPoolCount(null);
      } finally {
        // A superseded request must not end the loading state of the one that replaced it.
        if (!controller.signal.aborted) {
          setCountedInputs(inputs);
        }
      }
    };

    const timeoutId = setTimeout(fetchPoolCount, 300);
    return () => {
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [inputs]);

  return {
    poolCount,
    totalItems,
    emptyReason,
    dataStats,
    overseerrWarning,
    loadingPoolCount,
  };
}
