import { useState } from 'react';
import { api, ApiError } from './api/client';
import { Alert } from './components/Alert';
import { JsonInput } from './components/JsonInput';
import { RecordsTable } from './components/RecordsTable';
import { useRecords } from './hooks/useRecords';
import type { ErrorDetail, Source } from './types';

interface Notice {
  kind: 'success' | 'error';
  title: string;
  details?: ErrorDetail[];
}

export default function App() {
  const records = useRecords(25);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [highlightIds, setHighlightIds] = useState<Set<number>>(new Set());

  const handleSubmit = async (data: unknown, meta: { source: Source; filename?: string }): Promise<boolean> => {
    setSubmitting(true);
    setNotice(null);
    try {
      const result = await api.createRecords(data, meta);
      setNotice({ kind: 'success', title: `${result.message} Batch ${result.batch.id.slice(0, 8)}.` });
      setHighlightIds(new Set(result.records.map((r) => r.id)));
      records.filterByBatch(undefined);
      records.setPageNumber(1);
      records.refresh();
      return true;
    } catch (err) {
      if (err instanceof ApiError) {
        setNotice({ kind: 'error', title: err.message, details: err.details });
      } else {
        setNotice({ kind: 'error', title: 'Something went wrong while saving.' });
      }
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm(`Delete record ${id}? This cannot be undone.`)) return;
    try {
      await api.deleteRecord(id);
      setNotice({ kind: 'success', title: `Deleted record ${id}.` });
      records.refresh();
    } catch (err) {
      setNotice({ kind: 'error', title: err instanceof ApiError ? err.message : 'Failed to delete record.' });
    }
  };

  return (
    <div className="app">
      <header className="app__header">
        <div>
          <h1>
            <span className="logo">▣</span> DataVault
          </h1>
          <p className="muted">Validate JSON and store it in PostgreSQL.</p>
        </div>
      </header>

      <main className="app__main">
        {notice && <Alert kind={notice.kind} title={notice.title} details={notice.details} onDismiss={() => setNotice(null)} />}

        <JsonInput submitting={submitting} onSubmit={handleSubmit} />

        <RecordsTable
          page={records.page}
          loading={records.loading}
          error={records.error}
          highlightIds={highlightIds}
          batchId={records.batchId}
          onPageChange={records.setPageNumber}
          onClearBatchFilter={() => records.filterByBatch(undefined)}
          onFilterBatch={records.filterByBatch}
          onDelete={handleDelete}
          onRefresh={records.refresh}
        />
      </main>

      <footer className="app__footer muted">
        Accepts a JSON object or array of objects · max 1,000 records per import · 2 MB limit
      </footer>
    </div>
  );
}
