const BASE = '';

export interface User {
  id: number;
  name: string;
  label: string | null;
  role: 'member' | 'admin';
}

export interface SessionUser extends User {
  mustChangePin: boolean;
}

export interface PayTerms {
  effectiveFrom: string;
  shiftMinutes: number;
  overtimeGraceMinutes: number;
  overtimeEnabled: boolean;
  monthlySalaryMinor: number | null;
  overtimeHourlyMinor: number | null;
}

export interface AdminUser extends SessionUser {
  isActive: boolean;
  initialPin: string | null;
  payTerms: PayTerms | null;
  entryCount: number;
}

export interface AdminUsersResponse {
  currency: string;
  users: AdminUser[];
}

export interface PaySummaryRow {
  userId: number;
  name: string;
  label: string | null;
  isActive: boolean;
  shiftMinutes: number | null;
  workedMinutes: number;
  overtimeMinutes: number;
  overtimePayMinor: number;
  monthlySalaryMinor: number;
  totalReferenceMinor: number;
}

export interface PaySummaryResponse {
  month: string;
  currency: string;
  rows: PaySummaryRow[];
}

export interface MePayResponse {
  month: string;
  currency: string;
  terms: PayTerms | null;
  summary: {
    workedMinutes: number;
    overtimeMinutes: number;
    overtimePayMinor: number;
    monthlySalaryMinor: number;
    totalReferenceMinor: number;
  };
}

export interface PayTermsInput {
  shiftMinutes: number;
  overtimeGraceMinutes: number;
  overtimeEnabled: boolean;
  monthlySalaryMinor: number | null;
  overtimeHourlyMinor: number | null;
  effectiveFrom?: string;
}

export interface Entry {
  id: number;
  workDate: string;
  startAt: number;
  endAt: number | null;
  note: string | null;
  source: 'clock' | 'manual';
}

export interface OpenEntry {
  id: number;
  workDate: string;
  startAt: number;
}

export interface CreateEntryPayload {
  workDate: string;
  startTime: string;
  endTime: string;
  note?: string;
}

export interface PatchEntryPayload {
  workDate?: string;
  startTime?: string;
  endTime?: string;
  note?: string;
}

export interface MeResponse {
  user: SessionUser;
  timeZone: string;
  currency: string;
  openEntry: OpenEntry | null;
  today: {
    entries: Entry[];
    totalMinutes: number;
  };
}

export interface Absence {
  workDate: string;
  createdAt: number;
}

export interface AbsencesResponse {
  absences: Absence[];
}

export interface AdminSettings {
  timeZone: string;
  currency: string;
}

export interface EntriesResponse {
  entries: Entry[];
  days: Array<{ date: string; totalMinutes: number }>;
}

export interface ExportSummaryRow {
  userId: number;
  entryCount: number;
  totalMinutes: number;
}

export interface CalendarDay {
  date: string;
  count: number;
  totalMinutes: number;
}

interface ApiErrorBody {
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

/** Every non-2xx response is surfaced as an ApiError so screens can branch on status/code. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly details: unknown;

  constructor(status: number, code: string | null, message: string, details: unknown = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export function errorMessage(error: unknown, fallback: string): string {
  if (isApiError(error) && error.message) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

/**
 * `details.retryAfter` is produced by the API in either seconds or milliseconds
 * depending on the guard. Values of 1000+ are treated as milliseconds.
 */
export function retryAfterSeconds(details: unknown): number | null {
  if (!details || typeof details !== 'object') return null;
  const raw = (details as { retryAfter?: unknown }).retryAfter;
  const value = typeof raw === 'string' ? Number(raw) : raw;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  const seconds = value >= 1000 ? value / 1000 : value;
  return Math.max(1, Math.ceil(seconds));
}

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
};

async function parseApiError(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
  return new ApiError(
    res.status,
    body?.error?.code ?? null,
    body?.error?.message ?? `Request failed (${res.status})`,
    body?.error?.details ?? null,
  );
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, headers = {} } = options;
  const requestHeaders: Record<string, string> = { Accept: 'application/json', ...headers };
  const init: RequestInit = {
    method,
    headers: requestHeaders,
    credentials: 'same-origin',
  };
  if (body !== undefined && method !== 'GET') {
    requestHeaders['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, init);
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', "Can't reach the server. Check your connection.");
  }

  if (!res.ok) {
    const err = await parseApiError(res);
    redirectIfPinChangeRequired(err);
    throw err;
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

function redirectIfPinChangeRequired(err: ApiError): void {
  if (err.code === 'PIN_CHANGE_REQUIRED' && window.location.pathname !== '/change-pin') {
    window.location.assign('/change-pin');
  }
}

function numberFrom(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function normalizeSummaryRow(raw: unknown): ExportSummaryRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const userId = numberFrom(row.userId ?? row.id ?? row.user_id);
  if (userId === null) return null;

  const entryCount =
    numberFrom(row.entryCount ?? row.entriesCount ?? row.entry_count ?? row.count ?? row.entries) ?? 0;
  const minutes = numberFrom(row.totalMinutes ?? row.total_minutes ?? row.minutes);
  const hours = numberFrom(row.hours ?? row.totalHours ?? row.total_hours);
  const totalMinutes = minutes ?? (hours === null ? 0 : hours * 60);

  return {
    userId: Math.round(userId),
    entryCount: Math.max(0, Math.round(entryCount)),
    totalMinutes: Math.max(0, Math.round(totalMinutes)),
  };
}

function normalizeExportSummary(raw: unknown): ExportSummaryRow[] | null {
  let list: unknown = raw;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const record = raw as Record<string, unknown>;
    list = record.users ?? record.summary ?? record.rows ?? null;
  }
  if (!Array.isArray(list)) return null;
  const rows = list.map(normalizeSummaryRow).filter((row): row is ExportSummaryRow => row !== null);
  return rows;
}

async function fetchCsv(path: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', "Can't reach the server. Check your connection.");
  }
  if (!res.ok) {
    const err = await parseApiError(res);
    redirectIfPinChangeRequired(err);
    throw err;
  }
  return res;
}

async function exportCsv(from: string, to: string, userId: number): Promise<Response> {
  return fetchCsv(
    `/api/admin/export.csv?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&userId=${userId}`,
  );
}

/**
 * Optional endpoint: older deployments may not expose it. Returns null when the
 * endpoint is missing or returns an unexpected shape so the screen degrades
 * gracefully instead of breaking the export.
 */
async function exportSummary(from: string, to: string): Promise<ExportSummaryRow[] | null> {
  try {
    const raw = await api<unknown>(
      `/api/admin/export-summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    );
    return normalizeExportSummary(raw);
  } catch {
    return null;
  }
}

export const apiClient = {
  health: () => api<{ status: string; version: string }>('/api/health'),
  users: () => api<User[]>('/api/users'),
  login: (userId: number, pin: string) =>
    api<{ user: SessionUser; timeZone: string; currency: string }>('/api/auth/login', {
      method: 'POST',
      body: { userId, pin },
    }),
  logout: () => api<void>('/api/auth/logout', { method: 'POST', body: {} }),
  changePin: (currentPin: string, newPin: string) =>
    api<void>('/api/auth/change-pin', {
      method: 'POST',
      body: { currentPin, newPin },
    }),
  me: () => api<MeResponse>('/api/me'),
  clockIn: (idempotencyKey?: string) =>
    api<{ entry: Entry }>('/api/entries/clock-in', { method: 'POST', body: { idempotencyKey } }),
  clockOut: (idempotencyKey?: string) =>
    api<{ entry: Entry & { endAt: number } }>('/api/entries/clock-out', {
      method: 'POST',
      body: { idempotencyKey },
    }),
  entries: (from: string, to: string) =>
    api<EntriesResponse>(
      `/api/entries?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    ),
  openEntry: () => api<{ openEntry: OpenEntry | null }>('/api/entries/open'),
  calendar: (from: string, to: string) =>
    api<CalendarDay[]>(
      `/api/admin/calendar?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    ),
  adminUsers: () => api<AdminUsersResponse>('/api/admin/users'),
  adminSettings: () => api<AdminSettings>('/api/admin/settings'),
  updateAdminSettings: (timeZone: string) =>
    api<AdminSettings>('/api/admin/settings', { method: 'PUT', body: { timeZone } }),
  createUser: (body: {
    name: string;
    label?: string | null;
    role?: 'member' | 'admin';
    shiftMinutes: number;
    overtimeGraceMinutes?: number;
    overtimeEnabled?: boolean;
    monthlySalaryMinor?: number | null;
    overtimeHourlyMinor?: number | null;
  }) =>
    api<{ user: AdminUser; initialPin: string }>('/api/admin/users', {
      method: 'POST',
      body,
    }),
  patchUser: (
    id: number,
    body: { label?: string | null; role?: 'member' | 'admin'; isActive?: boolean },
  ) => api<AdminUser>(`/api/admin/users/${id}`, { method: 'PATCH', body }),
  deleteAdminUser: (id: number) =>
    api<void>(`/api/admin/users/${id}`, { method: 'DELETE' }),
  adminEntries: (userId: number, from: string, to: string) =>
    api<EntriesResponse>(
      `/api/admin/users/${userId}/entries?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    ),
  adminCreateEntry: (userId: number, body: CreateEntryPayload) =>
    api<{ entry: Entry }>(`/api/admin/users/${userId}/entries`, { method: 'POST', body }),
  adminPatchEntry: (userId: number, entryId: number, body: PatchEntryPayload) =>
    api<{ entry: Entry }>(`/api/admin/users/${userId}/entries/${entryId}`, {
      method: 'PATCH',
      body,
    }),
  adminDeleteEntry: (userId: number, entryId: number) =>
    api<void>(`/api/admin/users/${userId}/entries/${entryId}`, { method: 'DELETE' }),
  adminAbsences: (userId: number, from: string, to: string) =>
    api<AbsencesResponse>(
      `/api/admin/users/${userId}/absences?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    ),
  markAbsence: (userId: number, workDate: string) =>
    api<{ absence: Absence }>(
      `/api/admin/users/${userId}/absences/${encodeURIComponent(workDate)}`,
      { method: 'PUT' },
    ),
  unmarkAbsence: (userId: number, workDate: string) =>
    api<void>(`/api/admin/users/${userId}/absences/${encodeURIComponent(workDate)}`, {
      method: 'DELETE',
    }),
  resetUserPin: (id: number) =>
    api<{ initialPin: string }>(`/api/admin/users/${id}/reset-pin`, {
      method: 'POST',
      body: {},
    }),
  putPayTerms: (id: number, body: PayTermsInput) =>
    api<PayTerms>(`/api/admin/users/${id}/pay-terms`, { method: 'PUT', body }),
  paySummary: (month: string) =>
    api<PaySummaryResponse>(`/api/admin/pay-summary?month=${encodeURIComponent(month)}`),
  payExportCsv: (month: string) =>
    fetchCsv(`/api/admin/pay-export.csv?month=${encodeURIComponent(month)}`),
  mePay: (month?: string) =>
    api<MePayResponse>(
      month ? `/api/me/pay?month=${encodeURIComponent(month)}` : '/api/me/pay',
    ),
  exportCsv,
  exportSummary,
};
