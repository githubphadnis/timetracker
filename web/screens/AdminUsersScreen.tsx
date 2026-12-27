import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  apiClient,
  errorMessage,
  isApiError,
  type AdminUser,
  type AdminUsersResponse,
} from '../lib/api.js';
import { parseMoneyToMinor, todayWorkDate } from '../lib/format.js';
import { useSession } from '../lib/useSession.js';
import { BigButton } from '../components/BigButton.tsx';
import { Field } from '../components/Field.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { ToastContainer, useToasts } from '../components/Toast.tsx';

type ShiftMinutes = 480 | 600 | 720;
type GraceMinutes = 15 | 30;
type Role = 'member' | 'admin';

const ROLE_OPTIONS: ReadonlyArray<{ value: Role; label: string }> = [
  { value: 'member', label: 'Member' },
  { value: 'admin', label: 'Admin' },
];
const SHIFT_OPTIONS: ReadonlyArray<{ value: ShiftMinutes; label: string }> = [
  { value: 480, label: '8h' },
  { value: 600, label: '10h' },
  { value: 720, label: '12h' },
];
const GRACE_OPTIONS: ReadonlyArray<{ value: GraceMinutes; label: string }> = [
  { value: 15, label: '15 min' },
  { value: 30, label: '30 min' },
];

const INPUT_LABEL = 'mb-1 block text-base font-semibold text-slate-800';

function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="mb-4">
      <legend className={INPUT_LABEL}>{label}</legend>
      <div className={`grid gap-2 ${options.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <button
              key={String(option.value)}
              type="button"
              aria-pressed={selected}
              disabled={disabled}
              onClick={() => onChange(option.value)}
              className={`min-h-[64px] rounded-xl border-2 px-2 text-base font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-green-600 disabled:opacity-50 ${
                selected
                  ? 'border-green-700 bg-green-700 text-white'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

function shiftOption(minutes: number | undefined): ShiftMinutes {
  return minutes === 600 || minutes === 720 ? minutes : 480;
}

function graceOption(minutes: number | undefined): GraceMinutes {
  return minutes === 30 ? 30 : 15;
}

function minorToMajorText(minor: number): string {
  return (minor / 100).toFixed(2);
}

export default function AdminUsersScreen() {
  const { logout } = useSession();
  const { toasts, success, error, dismiss } = useToasts();

  const [data, setData] = useState<AdminUsersResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null);
  const [name, setName] = useState('');
  const [label, setLabel] = useState('');
  const [role, setRole] = useState<Role>('member');
  const [shiftMinutes, setShiftMinutes] = useState<ShiftMinutes>(480);
  const [graceMinutes, setGraceMinutes] = useState<GraceMinutes>(15);
  const [noOvertime, setNoOvertime] = useState(false);
  const [salaryText, setSalaryText] = useState('');
  const [overtimeText, setOvertimeText] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState(() => todayWorkDate());
  const [saving, setSaving] = useState(false);

  const [pinCard, setPinCard] = useState<{ name: string; pin: string } | null>(null);
  const [confirm, setConfirm] = useState<{
    kind: 'reset' | 'deactivate' | 'delete';
    user: AdminUser;
  } | null>(null);
  const [busyUserId, setBusyUserId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(null);
    try {
      setData(await apiClient.adminUsers());
    } catch (err) {
      if (isApiError(err) && err.status === 401) {
        void logout();
        return;
      }
      if (isApiError(err) && err.status === 403) {
        setFailed("You don't have permission to view users.");
        return;
      }
      setFailed(errorMessage(err, 'Could not load users.'));
    } finally {
      setLoading(false);
    }
  }, [logout]);

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = useCallback(async () => {
    try {
      setData(await apiClient.adminUsers());
    } catch (err) {
      if (isApiError(err) && err.status === 401) {
        void logout();
        return;
      }
      error(errorMessage(err, 'Could not refresh users.'));
    }
  }, [error, logout]);

  const openCreate = () => {
    setEditingUser(null);
    setName('');
    setLabel('');
    setRole('member');
    setShiftMinutes(480);
    setGraceMinutes(15);
    setNoOvertime(false);
    setSalaryText('');
    setOvertimeText('');
    setEffectiveFrom(todayWorkDate());
    setFormOpen(true);
  };

  const openEdit = (user: AdminUser) => {
    const terms = user.payTerms;
    setEditingUser(user);
    setName(user.name);
    setLabel(user.label ?? '');
    setRole(user.role);
    setShiftMinutes(shiftOption(terms?.shiftMinutes));
    setGraceMinutes(graceOption(terms?.overtimeGraceMinutes));
    setNoOvertime(terms ? !terms.overtimeEnabled : false);
    setSalaryText(
      terms?.monthlySalaryMinor !== null && terms?.monthlySalaryMinor !== undefined
        ? minorToMajorText(terms.monthlySalaryMinor)
        : '',
    );
    setOvertimeText(
      terms?.overtimeHourlyMinor !== null && terms?.overtimeHourlyMinor !== undefined
        ? minorToMajorText(terms.overtimeHourlyMinor)
        : '',
    );
    setEffectiveFrom(todayWorkDate());
    setFormOpen(true);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || !data) return;

    const trimmedName = name.trim();
    if (!editingUser && trimmedName === '') {
      error('Enter a name.');
      return;
    }

    let monthlySalaryMinor: number | null = null;
    if (salaryText.trim() !== '') {
      monthlySalaryMinor = parseMoneyToMinor(salaryText);
      if (monthlySalaryMinor === null) {
        error('Enter the base salary as a number with up to 2 decimals.');
        return;
      }
    }

    const overtimeEnabled = !noOvertime;
    let overtimeHourlyMinor: number | null = null;
    if (overtimeEnabled) {
      if (overtimeText.trim() === '') {
        error('Enter the overtime hourly rate, or tick No overtime.');
        return;
      }
      overtimeHourlyMinor = parseMoneyToMinor(overtimeText);
      if (overtimeHourlyMinor === null) {
        error('Enter the overtime hourly rate as a number with up to 2 decimals.');
        return;
      }
    }

    if (editingUser && !effectiveFrom) {
      error('Choose an effective date.');
      return;
    }

    const payTerms = {
      shiftMinutes,
      overtimeGraceMinutes: graceMinutes,
      overtimeEnabled,
      monthlySalaryMinor,
      overtimeHourlyMinor,
    };

    setSaving(true);
    try {
      if (editingUser) {
        await apiClient.putPayTerms(editingUser.id, { ...payTerms, effectiveFrom });
        setFormOpen(false);
        success('Shift and pay updated ✓');
        await refresh();
      } else {
        const result = await apiClient.createUser({
          name: trimmedName,
          label: label.trim() || null,
          role,
          ...payTerms,
        });
        setFormOpen(false);
        setPinCard({ name: result.user.name, pin: result.initialPin });
        success('User created ✓');
        await refresh();
      }
    } catch (err) {
      if (isApiError(err) && err.status === 401) {
        void logout();
        return;
      }
      error(errorMessage(err, editingUser ? 'Could not update shift and pay.' : 'Could not create user.'));
    } finally {
      setSaving(false);
    }
  };

  const handleResetPin = async (user: AdminUser) => {
    if (busyUserId !== null) return;
    setBusyUserId(user.id);
    try {
      const result = await apiClient.resetUserPin(user.id);
      setConfirm(null);
      setPinCard({ name: user.name, pin: result.initialPin });
      success('PIN reset ✓');
      await refresh();
    } catch (err) {
      if (isApiError(err) && err.status === 401) {
        void logout();
        return;
      }
      error(errorMessage(err, 'Could not reset PIN.'));
    } finally {
      setBusyUserId(null);
    }
  };

  const handleToggleActive = async (user: AdminUser) => {
    if (busyUserId !== null) return;
    setBusyUserId(user.id);
    try {
      await apiClient.patchUser(user.id, { isActive: !user.isActive });
      setConfirm(null);
      success(user.isActive ? 'User deactivated ✓' : 'User reactivated ✓');
      await refresh();
    } catch (err) {
      if (isApiError(err) && err.status === 401) {
        void logout();
        return;
      }
      error(errorMessage(err, 'Could not update user.'));
    } finally {
      setBusyUserId(null);
    }
  };

  const handleDeleteUser = async (user: AdminUser) => {
    if (busyUserId !== null) return;
    setBusyUserId(user.id);
    try {
      await apiClient.deleteAdminUser(user.id);
      setConfirm(null);
      success('User deleted ✓');
      await refresh();
    } catch (err) {
      if (isApiError(err) && err.status === 401) {
        void logout();
        return;
      }
      error(errorMessage(err, 'Could not delete user.'));
    } finally {
      setBusyUserId(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 px-4">
        <div className="h-12 w-12 animate-pulse rounded-full bg-green-700" aria-hidden="true" />
        <p className="mt-4 text-base text-slate-600">Loading…</p>
      </div>
    );
  }

  const currency = data?.currency ?? 'INR';

  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="border-b border-slate-200 bg-white px-4 pb-2 pt-[calc(0.5rem_+_env(safe-area-inset-top))]">
        <div className="mx-auto flex max-w-sm items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            <Link
              to="/"
              className="inline-flex min-h-[48px] items-center text-base font-semibold text-green-800 hover:underline"
            >
              ← Today
            </Link>
            <Link
              to="/admin/pay"
              className="inline-flex min-h-[48px] items-center text-base font-semibold text-green-800 hover:underline"
            >
              Summary
            </Link>
          </div>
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
        <h1 className="mb-4 text-2xl font-bold text-slate-900">Users</h1>

        {failed ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center">
            <p className="text-base text-red-800">{failed}</p>
            <BigButton onClick={() => void load()} variant="outline" className="mt-4">
              Try again
            </BigButton>
          </div>
        ) : (
          <>
            <div className="mb-4">
              <BigButton onClick={openCreate} variant="primary">
                New User
              </BigButton>
            </div>

            <div className="space-y-3">
              {data?.users.map((user) => (
                <article
                  key={user.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-lg font-semibold text-slate-900">{user.name}</p>
                      {user.label ? <p className="text-base text-slate-600">{user.label}</p> : null}
                      <p className="mt-1 text-base text-slate-700">
                        {user.role === 'admin' ? 'Admin' : 'Member'} ·{' '}
                        {user.isActive ? 'Active' : 'Inactive'}
                      </p>
                    </div>
                  </div>

                  {user.mustChangePin && user.initialPin ? (
                    <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3">
                      <p className="text-sm font-semibold text-amber-900">
                        PIN not set yet — share this with them
                      </p>
                      <p className="text-3xl font-bold tracking-[0.3em] text-slate-900">
                        {user.initialPin}
                      </p>
                    </div>
                  ) : (
                    <p className="mt-2 text-base text-slate-600">PIN: ****</p>
                  )}

                  <div className="mt-4 flex flex-col gap-2">
                    <BigButton
                      variant="outline"
                      className="text-base"
                      disabled={busyUserId !== null}
                      onClick={() => openEdit(user)}
                    >
                      Configure Shift &amp; Pay
                    </BigButton>
                    <Link
                      to={`/admin/entries?userId=${user.id}`}
                      className="flex min-h-[72px] w-full items-center justify-center rounded-xl border-2 border-slate-900 bg-white px-4 text-base font-bold text-slate-900 shadow-sm transition-colors hover:bg-slate-100 focus:outline-none focus-visible:ring-4 focus-visible:ring-green-300"
                    >
                      Entries
                    </Link>
                    <div className="grid grid-cols-2 gap-2">
                      <BigButton
                        variant="outline"
                        className="text-base"
                        disabled={busyUserId !== null || !user.isActive}
                        onClick={() => setConfirm({ kind: 'reset', user })}
                      >
                        Reset PIN
                      </BigButton>
                      {user.isActive ? (
                        <BigButton
                          variant="danger"
                          className="text-base"
                          disabled={busyUserId !== null}
                          onClick={() => setConfirm({ kind: 'deactivate', user })}
                        >
                          Deactivate
                        </BigButton>
                      ) : (
                        <BigButton
                          variant="primary"
                          className="text-base"
                          disabled={busyUserId !== null}
                          onClick={() => void handleToggleActive(user)}
                        >
                          Reactivate
                        </BigButton>
                      )}
                    </div>
                    <BigButton
                      variant="danger"
                      className="text-base"
                      disabled={busyUserId !== null}
                      onClick={() => setConfirm({ kind: 'delete', user })}
                    >
                      Delete
                    </BigButton>
                  </div>
                </article>
              ))}
            </div>

            {data && data.users.length === 0 ? (
              <p className="mt-4 text-center text-base text-slate-600">No users yet.</p>
            ) : null}
          </>
        )}

        <ToastContainer toasts={toasts} onDismiss={dismiss} />

        <Sheet
          open={formOpen}
          onClose={() => {
            if (!saving) setFormOpen(false);
          }}
          title={editingUser ? 'Configure Shift & Pay' : 'New User'}
        >
          <form onSubmit={(event) => void handleSubmit(event)}>
            {editingUser ? (
              <p className="mb-4 text-base text-slate-700">
                Updating <strong className="font-semibold text-slate-900">{editingUser.name}</strong>
              </p>
            ) : (
              <>
                <Field label="Name" value={name} onChange={setName} required maxLength={80} />
                <Field
                  label="Label (optional)"
                  value={label}
                  onChange={setLabel}
                  placeholder="e.g. Staff"
                  maxLength={80}
                />
                <Segmented
                  label="Role"
                  value={role}
                  options={ROLE_OPTIONS}
                  onChange={setRole}
                  disabled={saving}
                />
              </>
            )}

            <Segmented
              label="Shift hours"
              value={shiftMinutes}
              options={SHIFT_OPTIONS}
              onChange={setShiftMinutes}
              disabled={saving}
            />
            <Segmented
              label="Grace time"
              value={graceMinutes}
              options={GRACE_OPTIONS}
              onChange={setGraceMinutes}
              disabled={saving}
            />

            <Field
              label={`Base salary (optional, ${currency})`}
              value={salaryText}
              onChange={setSalaryText}
              placeholder="e.g. 25000"
              inputMode="decimal"
              disabled={saving}
            />

            <label className="mb-2 flex min-h-[64px] cursor-pointer items-center gap-3 text-base font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={noOvertime}
                onChange={(event) => setNoOvertime(event.target.checked)}
                disabled={saving}
                className="h-6 w-6 accent-green-700"
              />
              No overtime
            </label>

            <Field
              label={`Overtime hourly rate (${currency})`}
              value={overtimeText}
              onChange={setOvertimeText}
              placeholder="e.g. 200"
              inputMode="decimal"
              disabled={saving || noOvertime}
              required={!noOvertime}
            />

            {editingUser ? (
              <Field
                label="Effective from"
                type="date"
                value={effectiveFrom}
                onChange={setEffectiveFrom}
                required
                disabled={saving}
              />
            ) : null}

            <div className="mt-2 flex flex-col gap-2">
              <BigButton type="submit" disabled={saving}>
                {saving ? 'Saving…' : editingUser ? 'Save changes' : 'Create user'}
              </BigButton>
              <BigButton
                variant="outline"
                onClick={() => setFormOpen(false)}
                disabled={saving}
              >
                Cancel
              </BigButton>
            </div>
          </form>
        </Sheet>

        <Sheet
          open={confirm !== null}
          onClose={() => {
            if (busyUserId === null) setConfirm(null);
          }}
          title={
            confirm?.kind === 'delete'
              ? 'Delete this user?'
              : confirm?.kind === 'reset'
                ? 'Reset this PIN?'
                : 'Deactivate this user?'
          }
        >
          {confirm ? (
            <>
              <p className="mb-6 text-base text-slate-700">
                {confirm.kind === 'reset'
                  ? `A new PIN will be generated for ${confirm.user.name}. They will be signed out and must choose their own PIN next time.`
                  : confirm.kind === 'delete'
                    ? `This permanently deletes ${confirm.user.name} and their ${confirm.user.entryCount} ${confirm.user.entryCount === 1 ? 'time entry' : 'time entries'}. This cannot be undone.`
                    : `${confirm.user.name} will be signed out and won't appear on the login screen. Their hours stay saved.`}
              </p>
              <div className="flex flex-col gap-2">
                <BigButton
                  variant={confirm.kind === 'reset' ? 'primary' : 'danger'}
                  disabled={busyUserId !== null}
                  onClick={() =>
                    void (confirm.kind === 'reset'
                      ? handleResetPin(confirm.user)
                      : confirm.kind === 'delete'
                        ? handleDeleteUser(confirm.user)
                        : handleToggleActive(confirm.user))
                  }
                >
                  {busyUserId !== null
                    ? 'Working…'
                    : confirm.kind === 'reset'
                      ? 'Reset PIN'
                      : confirm.kind === 'delete'
                        ? 'Delete permanently'
                        : 'Deactivate'}
                </BigButton>
                <BigButton
                  variant="outline"
                  disabled={busyUserId !== null}
                  onClick={() => setConfirm(null)}
                >
                  Cancel
                </BigButton>
              </div>
            </>
          ) : null}
        </Sheet>

        <Sheet open={pinCard !== null} onClose={() => setPinCard(null)} title="Share this PIN">
          {pinCard ? (
            <>
              <p className="text-base text-slate-700">
                Give this PIN to <strong className="font-semibold text-slate-900">{pinCard.name}</strong>.
                It only shows once.
              </p>
              <p className="my-4 rounded-xl border-2 border-green-700 bg-green-50 py-4 text-center text-4xl font-bold tracking-[0.35em] text-slate-900">
                {pinCard.pin}
              </p>
              <p className="mb-4 text-base text-slate-700">
                They will choose their own PIN the first time they sign in.
              </p>
              <BigButton onClick={() => setPinCard(null)}>Done</BigButton>
            </>
          ) : null}
        </Sheet>
      </main>
    </div>
  );
}
