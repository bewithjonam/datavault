export type JsonObject = Record<string, unknown>;
export type Source = 'paste' | 'upload';

export interface RecordRow {
  id: number;
  batchId: string;
  position: number;
  data: JsonObject;
  createdAt: string;
}

export interface BatchRow {
  id: string;
  source: Source;
  filename: string | null;
  recordCount: number;
  createdAt: string;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ErrorDetail {
  path: string;
  message: string;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: ErrorDetail[] };
}

export interface CreateRecordsResponse {
  message: string;
  batch: BatchRow;
  records: RecordRow[];
}
