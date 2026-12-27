import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient, errorMessage, isApiError, retryAfterSeconds, type User } from '../lib/api.js';
import { BigButton } from '../components/BigButton.tsx';
import { InstallAppButton } from '../components/InstallAppButton.tsx';
import { formatWait } from '../lib/format.js';
import { PinPad } from '../components/PinPad.tsx';
import { ToastContainer, useToasts } from '../components/Toast.tsx';

export default function LoginScreen() {
  const navigate = useNavigate();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [pin, setPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [shake, setShake] = useState(false);
  const { toasts, error, dismiss } = useToasts();

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const list = await apiClient.users();
      setUsers(list);
    } catch (err) {
      setLoadFailed(true);
      if (isApiError(err) && err.status === 429) {
        const seconds = retryAfterSeconds(err.details);
        error(`Too many tries from this device. Wait ${formatWait(seconds)}.`, 6000);
      } else {
        error(errorMessage(err, 'Could not load users. Check your connection.'), 6000);
      }
    } finally {
      setLoading(false);
    }
  }, [error]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const clearSelection = () => {
    setSelectedUser(null);
    setPin('');
    window.scrollTo({ top: 0 });
  };

  const handleSelect = (user: User) => {
    if (submitting) return;
    setSelectedUser(user);
    setPin('');
    window.scrollTo({ top: 0 });
  };

  const failPin = (message: string) => {
    setPin('');
    setShake(true);
    window.setTimeout(() => setShake(false), 450);
    error(message);
  };

  const handlePinSubmit = async (value: string) => {
    if (!selectedUser || submitting) return;
    setSubmitting(true);
    try {
      const result = await apiClient.login(selectedUser.id, value);
      if (navigator.vibrate) navigator.vibrate(30);
      navigate(result.user.mustChangePin ? '/change-pin' : '/', { replace: true });
    } catch (err) {
      if (isApiError(err)) {
        if (err.status === 423 || err.code === 'LOCKED_OUT') {
          failPin(`Too many tries. Wait ${formatWait(retryAfterSeconds(err.details))}.`);
        } else if (err.status === 429 || err.code === 'TOO_MANY_REQUESTS') {
          failPin(`Too many tries from this device. Wait ${formatWait(retryAfterSeconds(err.details))}.`);
        } else if (err.status === 401) {
          failPin("That PIN didn't work. Try again.");
        } else if (err.status === 0) {
          error("Can't reach the server. Check your connection.");
        } else {
          failPin('Something went wrong. Try again.');
        }
      } else {
        failPin('Something went wrong. Try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 px-4">
        <div className="h-12 w-12 animate-pulse rounded-full bg-green-700" aria-hidden="true" />
        <p className="mt-4 text-base text-slate-600">Loading…</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 px-4 pt-[calc(1.5rem_+_env(safe-area-inset-top))] pb-[calc(1.5rem_+_env(safe-area-inset-bottom))]">
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col">
        {selectedUser ? (
          <>
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={clearSelection}
                disabled={submitting}
                className="inline-flex min-h-[48px] items-center text-base font-semibold text-green-800 hover:underline disabled:opacity-50"
              >
                ← Choose name
              </button>
              <InstallAppButton />
            </div>

            <div className="flex flex-1 flex-col justify-center py-2">
              <div
                className={`rounded-2xl bg-white p-3 shadow-sm sm:p-4 ${shake ? 'animate-pin-shake' : ''}`}
              >
                <PinPad
                  label={`PIN for ${selectedUser.name}`}
                  value={pin}
                  onChange={setPin}
                  onSubmit={(value) => void handlePinSubmit(value)}
                  disabled={submitting}
                />
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-green-700 text-xl font-bold text-white"
                  aria-hidden="true"
                >
                  T
                </div>
                <h1 className="text-2xl font-bold text-slate-900">Timetracker</h1>
              </div>
              <InstallAppButton />
            </div>

            {loadFailed ? (
              <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center">
                <p className="text-base text-red-800">Could not load the list of people.</p>
                <BigButton onClick={() => void loadUsers()} variant="outline" className="mt-4">
                  Try again
                </BigButton>
              </div>
            ) : (
              <>
                <p className="mb-4 text-center text-base text-slate-600">Tap your name, then enter your PIN</p>

                <div className="grid grid-cols-1 gap-3">
                  {users.map((u) => (
                    <BigButton
                      key={u.id}
                      onClick={() => handleSelect(u)}
                      disabled={submitting}
                    >
                      {u.name}
                      {u.label ? ` · ${u.label}` : ''}
                    </BigButton>
                  ))}
                </div>

                {users.length === 0 ? (
                  <p className="mt-4 text-center text-base text-slate-600">
                    No one is set up yet. Ask an admin to add people.
                  </p>
                ) : null}
              </>
            )}
          </>
        )}

        <ToastContainer toasts={toasts} onDismiss={dismiss} />
      </div>
    </div>
  );
}
