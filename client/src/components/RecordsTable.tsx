import type { Page, RecordRow } from '../types';
import { formatDate } from '../utils/json';
import { JsonViewer } from './JsonViewer';

interface Props {
  page: Page<RecordRow> | null;
  loading: boolean;
  error: string | null;
  highlightIds: Set<number>;
  batchId: string | undefined;
  onPageChange: (page: number) => void;
  onClearBatchFilter: () => void;
  onFilterBatch: (batchId: string) => void;
  onDelete: (id: number) => void;
  onRefresh: () => void;
}

export function RecordsTable({
  page,
  loading,
  error,
  highlightIds,
  batchId,
  onPageChange,
  onClearBatchFilter,
  onFilterBatch,
  onDelete,
  onRefresh,
}: Props) {
  return (
    <section className="card">
      <header className="card__header">
        <div>
          <h2>Stored records</h2>
          <p className="muted">
            {page ? `${page.total.toLocaleString()} record${page.total === 1 ? '' : 's'} in PostgreSQL` : 'Loading…'}
            {batchId && (
              <>
                {' '}· filtered to batch <code>{batchId.slice(0, 8)}</code>{' '}
                <button type="button" className="link" onClick={onClearBatchFilter}>
                  clear filter
                </button>
              </>
            )}
          </p>
        </div>
        <div className="toolbar">
          <button type="button" className="btn btn--ghost" onClick={onRefresh} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </header>

      {error && <p className="status status--error">{error}</p>}

      {page && page.items.length === 0 && !loading && (
        <div className="empty">
          <p>No records yet.</p>
          <p className="muted">Paste some JSON above and click “Save to database”.</p>
        </div>
      )}

      {page && page.items.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: 70 }}>ID</th>
                <th>Data</th>
                <th style={{ width: 120 }}>Batch</th>
                <th style={{ width: 170 }}>Created</th>
                <th style={{ width: 80 }} aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {page.items.map((r) => (
                <tr key={r.id} className={highlightIds.has(r.id) ? 'row--new' : ''}>
                  <td className="mono">{r.id}</td>
                  <td>
                    <JsonViewer value={r.data} />
                  </td>
                  <td>
                    <button
                      type="button"
                      className="link mono"
                      title={`Filter by batch ${r.batchId}`}
                      onClick={() => onFilterBatch(r.batchId)}
                    >
                      {r.batchId.slice(0, 8)}
                    </button>
                    <span className="muted"> #{r.position + 1}</span>
                  </td>
                  <td className="muted">{formatDate(r.createdAt)}</td>
                  <td className="right">
                    <button type="button" className="btn btn--danger btn--sm" onClick={() => onDelete(r.id)}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {page && page.totalPages > 1 && (
        <nav className="pagination" aria-label="Pagination">
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => onPageChange(page.page - 1)} disabled={page.page <= 1 || loading}>
            ← Previous
          </button>
          <span className="muted">
            Page {page.page} of {page.totalPages}
          </span>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => onPageChange(page.page + 1)}
            disabled={page.page >= page.totalPages || loading}
          >
            Next →
          </button>
        </nav>
      )}
    </section>
  );
}
