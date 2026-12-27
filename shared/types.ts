export interface ApiError {
  code: string;
  message: string;
  details?: unknown;
}

export interface OpenEntry {
  id: number;
  workDate: string;
  startAt: number;
}

export interface MeResponse {
  user: {
    id: number;
    name: string;
    label: string | null;
    role: string;
    mustChangePin: boolean;
  };
  timeZone: string;
  currency: string;
  openEntry: OpenEntry | null;
  today: {
    entries: Array<{
      id: number;
      startAt: number;
      endAt: number | null;
      note: string | null;
      source: string;
    }>;
    totalMinutes: number;
  };
}
