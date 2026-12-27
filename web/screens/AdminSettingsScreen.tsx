import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { isValidTimeZone } from '@shared/time.js';
import { apiClient, errorMessage, isApiError, type AdminSettings } from '../lib/api.js';
import { useSession } from '../lib/useSession.js';
import type { AuthContext } from '../components/AuthGate.tsx';
import { BigButton } from '../components/BigButton.tsx';
import { ToastContainer, useToasts } from '../components/Toast.tsx';

const CONTROL_CLASSES =
  'w-full min-h-[64px] rounded-xl border-2 border-slate-300 bg-white px-4 text-lg text-slate-900 ' +
  'placeholder:text-slate-400 focus:border-green-700 focus:outline-none focus:ring-2 focus:ring-green-300 ' +
  'disabled:bg-slate-100 disabled:text-slate-500';

const SUPPORTED_TIME_ZONES: string[] = (() => {
  try {
    const supportedValuesOf = (
      Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
    ).supportedValuesOf;
    return typeof supportedValuesOf === 'function' ? supportedValuesOf('timeZone') : [];
  } catch {
    return [];
  }
})();

/** Supported IANA zones plus the current setting (aliases such as Asia/Kolkata may be absent). */
function buildTimeZoneOptions(current: string): string[] {
  const zones = new Set(SUPPORTED_TIME_ZONES);
  zones.add(current);
  return [...zones].sort((a, b) => a.localeCompare(b));
}

export default function AdminSettingsScreen() {
  const { logout } = useSession();
  const { applyTimeZone } = useOutletContext<AuthContext>();
  const { toasts, success, error, dismiss } = useToasts();

  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [selected, setSelected] = useState('');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(null);
    try {
      const data = await apiClient.adminSettings();
      setSettings(data);
      setSelected(data.timeZone);
    } catch (err) {
      if (isApiError(err) && err.status === 401) {
        void logout();
        return;
      }
      if (isApiError(err) && err.status === 403) {
        setFailed("You don't have permission to view settings.");
        return;
      }
      setFailed(errorMessage(err, 'Could not load settings.'));
    } finally {
      setLoading(false);
    }
  }, [logout]);

  useEffect(() => {
    void load();
  }, [load]);

  const options = useMemo(
    () => buildTimeZoneOptions(settings?.timeZone ?? selected),
    [settings?.timeZone, selected],
  );
  const useSelect = SUPPORTED_TIME_ZONES.length > 0;

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!settings || saving) return;

    const timeZone = selected.trim();
    if (!isValidTimeZone(timeZone)) {
      error('Enter a valid time zone, for example Asia/Kolkata.');
      return;
    }

    setSaving(true);
    try {
      const updated = await apiClient.updateAdminSettings(timeZone);
      setSettings(updated);
      setSelected(updated.timeZone);
      applyTimeZone(updated.timeZone);
      success('Timezone saved ✓');
    } catch (err) {
      if (isApiError(err) && err.status === 401) {
        void logout();
        return;
      }
      if (isApiError(err) && err.status === 403) {
        error("You don't have permission to change settings.");
        return;
      }
      error(errorMessage(err, 'Could not save settings.'));
    } finally {
      setSaving(false);
    }
  };

  if (loading && !settings) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 px-4">
        <div className="h-12 w-12 animate-pulse rounded-full bg-green-700" aria-hidden="true" />
        <p className="mt-4 text-base text-slate-600">Loading…</p>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="border-b border-slate-200 bg-white px-4 pb-2 pt-[calc(0.5rem_+_env(safe-area-inset-top))]">
        <div className="mx-auto flex max-w-sm items-center justify-between gap-3">
          <Link
            to="/"
            className="inline-flex min-h-[48px] items-center text-base font-semibold text-green-800 hover:underline"
          >
            ← Today
          </Link>
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex min-h-[48px] items-center px-2 text-base font-semibold text-slate-600 hover:underline"
          >
            Sign out
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-sm px-4 py-6 pb-[calc(2rem_+_env(safe-area-inset-bottom))]">
        <h1 className="mb-4 text-2xl font-bold text-slate-900">Settings</h1>

        {failed ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center">
            <p className="text-base text-red-800">{failed}</p>
            <BigButton onClick={() => void load()} variant="outline" className="mt-4">
              Try again
            </BigButton>
          </div>
        ) : settings ? (
          <form onSubmit={(event) => void handleSave(event)} noValidate>
            <label
              htmlFor="settings-timezone"
              className="mb-1 block text-base font-semibold text-slate-800"
            >
              Time zone
            </label>
            {useSelect ? (
              <select
                id="settings-timezone"
                value={selected}
                onChange={(event) => setSelected(event.target.value)}
                disabled={saving}
                className={CONTROL_CLASSES}
              >
                {options.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id="settings-timezone"
                type="text"
                value={selected}
                onChange={(event) => setSelected(event.target.value)}
                placeholder="Asia/Kolkata"
                disabled={saving}
                autoComplete="off"
                className={CONTROL_CLASSES}
              />
            )}
            <p className="mt-2 text-base text-slate-600">
              This controls dates, week and month boundaries, reports and the 03:00 daily backup.
              Entries already saved keep the date they were saved with.
            </p>

            <p className="mt-4 text-base text-slate-600">
              Currency: <strong className="font-semibold text-slate-800">{settings.currency}</strong>{' '}
              (set by the server configuration)
            </p>

            <div className="mt-6">
              <BigButton
                type="submit"
                disabled={saving || selected.trim() === settings.timeZone}
              >
                {saving ? 'Saving…' : 'Save'}
              </BigButton>
            </div>
          </form>
        ) : null}

        <ToastContainer toasts={toasts} onDismiss={dismiss} />
      </main>
    </div>
  );
}
