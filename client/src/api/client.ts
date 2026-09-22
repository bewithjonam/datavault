import type { ApiErrorBody, CreateRecordsResponse, ErrorDetail, Page, RecordRow, Source } from '../types';

const BASE = import.meta.env.VITE_API_BASE_URL ?? '/api';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details: ErrorDetail[] = [],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the API. Is the server running?');
  }

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON response, handled below */
  }

  if (!res.ok) {
    const err = (body as ApiErrorBody | null)?.error;
    throw new ApiError(res.status, err?.code ?? 'HTTP_ERROR', err?.message ?? `Request failed with status ${res.status}`, err?.details ?? []);
  }
  return body as T;
}

export const api = {
  createRecords(data: unknown, meta: { source: Source; filename?: string }) {
    return request<CreateRecordsResponse>('/records', {
      method: 'POST',
      body: JSON.stringify({ data, ...meta }),
    });
  },
  listRecords(params: { page: number; pageSize: number; batchId?: string }) {
    const qs = new URLSearchParams({ page: String(params.page), pageSize: String(params.pageSize) });
    if (params.batchId) qs.set('batchId', params.batchId);
    return request<Page<RecordRow>>(`/records?${qs.toString()}`);
  },
  deleteRecord(id: number) {
    return request<void>(`/records/${id}`, { method: 'DELETE' });
  },
};
