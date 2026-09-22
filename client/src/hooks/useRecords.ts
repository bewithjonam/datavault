import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';
import type { Page, RecordRow } from '../types';

interface State {
  page: Page<RecordRow> | null;
  loading: boolean;
  error: string | null;
}

export function useRecords(pageSize = 25) {
  const [pageNumber, setPageNumber] = useState(1);
  const [batchId, setBatchId] = useState<string | undefined>(undefined);
  const [state, setState] = useState<State>({ page: null, loading: true, error: null });
  const [tick, setTick] = useState(0);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: null }));
    api
      .listRecords({ page: pageNumber, pageSize, batchId })
      .then((page) => {
        if (cancelled) return;
        // If a deletion emptied the current page, step back one page.
        if (page.items.length === 0 && page.page > 1 && page.total > 0) {
          setPageNumber(page.totalPages);
          return;
        }
        setState({ page, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({ page: null, loading: false, error: err instanceof ApiError ? err.message : 'Failed to load records.' });
      });
    return () => {
      cancelled = true;
    };
  }, [pageNumber, pageSize, batchId, tick]);

  const filterByBatch = useCallback((id: string | undefined) => {
    setBatchId(id);
    setPageNumber(1);
  }, []);

  return { ...state, pageNumber, setPageNumber, batchId, filterByBatch, refresh };
}
