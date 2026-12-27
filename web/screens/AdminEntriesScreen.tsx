import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  apiClient,
  errorMessage,
  isApiError,
  type AdminUser,
  type Entry,
} from '../lib/api.js';
import { addDays, getWeekBounds } from '@shared/time.js';
import {
  formatDurationMinutes,
  formatTimeInput,
  formatWeekday,
  formatWorkDate,
  todayWorkDate,
} from '../lib/format.js';
import { useSession } from '../lib/useSession.js';
import { BigButton } from '../components/BigButton.tsx';
import { EntryRow } from '../components/EntryRow.tsx';
import { WeekNav } from '../components/WeekNav.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { Field } from '../components/Field.tsx';
import { ToastContainer, useToasts } from '../components/Toast.tsx';

const SELECT_CLASSES =
  'w-full min-h-[64px] rounded-xl border-2 border-slate-300 bg-white px-4 text-lg text-slate-900 ' +
  'focus:border-green-700 focus:outline-none focus:ring-2 focus:ring-green-300 disabled:bg-slate-100';

export default function AdminEntriesScreen() {
  const { logout } = useSession();
  const { toasts, success, error, dismiss } = useToasts();
  const [searchParams] = useSearchParams();

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersFailed, setUsersFailed] = useState<string | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);

  const [weekFrom, setWeekFrom] = useState(() => getWeekBounds(formatWorkDate(Date.now())).from);
  const weekTo = addDays(weekFrom, 6);

  const [entries, setEntries] = useState<Entry[]>([]);
  const [totalMinutes, setTotalMinutes] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Absences for the selected user's viewed week
  const [absentDates, setAbsentDates] = useState<Set<string>>(() => new Set());
  const [absencesLoading, setAbsencesLoading] = useState(false);
  const [absencesError, setAbsencesError] = useState<string | null>(null);
  const [absencePending, setAbsencePending] = useState<string | null>(null);

  // Add entry sheet
  const [addOpen, setAddOpen] = useState(false);
  const [addWorkDate, setAddWorkDate] = useState('');
  const [addStartTime, setAddStartTime] = useState('');
  const [addEndTime, setAddEndTime] = useState('');
  const [addNote, setAddNote] = useState('');
  const [adding, setAdding] = useState(false);

  // Edit sheet
  const [editOpen, setEditOpen] = useState(false);
  const [editId, setEditId] = useState(0);
  const [editIsOpen, setEditIsOpen] = useState(false);
  const [editWorkDate, setEditWorkDate] = useState('');
  const [editStartTime, setEditStartTime] = useState('');
  const [editEndTime, setEditEndTime] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editing, setEditing] = useState(false);

  // Delete confirm
  const [delId, setDelId] = useState(0);
  const [delOpen, setDelOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const handleError = useCallback(
    (err: unknown, fallback: string) => {
      if (isApiError(err) && err.status === 401) {
        void logout();
        return;
      }
      error(errorMessage(err, fallback));
    },
    [error, logout],
  );

  const loadUsers = useCallback(async () => {
    setUsersLoading(true);
    setUsersFailed(null);
    try {
      const data = await apiClient.adminUsers();
      setUsers(data.users);
      const requested = Number(searchParams.get('userId'));
      setSelectedUserId((current) => {
        if (current !== null && data.users.some((u) => u.id === current)) return current;
        if (Number.isInteger(requested) && data.users.some((u) => u.id === requested)) {
          return requested;
        }
        return (data.users.find((u) => u.isActive) ?? data.users[0])?.id ?? null;
      });
    } catch (err) {
      if (isApiError(err) && err.status === 401) {
        void logout();
        return;
      }
      setUsersFailed(errorMessage(err, 'Could not load users.'));
    } finally {
      setUsersLoading(false);
    }
  }, [logout, searchParams]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const loadWeek = useCallback(
    async (userId: number, from: string, to: string) => {
      setLoading(true);
      setLoadError(null);
      try {
        const data = await apiClient.adminEntries(userId, from, to);
        setEntries(data.entries);
        setTotalMinutes(data.days.reduce((sum, day) => sum + day.totalMinutes, 0));
      } catch (err) {
        setEntries([]);
        setTotalMinutes(0);
        if (isApiError(err) && err.status === 401) {
          void logout();
          return;
        }
        setLoadError(errorMessage(err, 'Could not load entries.'));
      } finally {
        setLoading(false);
      }
    },
    [logout],
  );

  useEffect(() => {
    if (selectedUserId === null) {
      setEntries([]);
      setTotalMinutes(0);
      setLoadError(null);
      return;
    }
    void loadWeek(selectedUserId, weekFrom, weekTo);
  }, [loadWeek, selectedUserId, weekFrom, weekTo]);

  const loadAbsences = useCallback(
    async (userId: number, from: string, to: string) => {
      setAbsencesLoading(true);
      setAbsencesError(null);
      try {
        const data = await apiClient.adminAbsences(userId, from, to);
        setAbsentDates(new Set(data.absences.map((absence) => absence.workDate)));
      } catch (err) {
        setAbsentDates(new Set());
        if (isApiError(err) && err.status === 401) {
          void logout();
          return;
        }
        setAbsencesError(errorMessage(err, 'Could not load absences.'));
      } finally {
        setAbsencesLoading(false);
      }
    },
    [logout],
  );

  useEffect(() => {
    if (selectedUserId === null) {
      setAbsentDates(new Set());
      setAbsencesError(null);
      setAbsencesLoading(false);
      return;
    }
    void loadAbsences(selectedUserId, weekFrom, weekTo);
  }, [loadAbsences, selectedUserId, weekFrom, weekTo]);

  const toggleAbsence = async (workDate: string) => {
    if (selectedUserId === null || absencePending !== null) return;
    const isAbsent = absentDates.has(workDate);
    setAbsencePending(workDate);
    try {
      if (isAbsent) {
        await apiClient.unmarkAbsence(selectedUserId, workDate);
        setAbsentDates((prev) => {
          const next = new Set(prev);
          next.delete(workDate);
          return next;
        });
        if (navigator.vibrate) navigator.vibrate(30);
        success('Absence removed');
      } else {
        await apiClient.markAbsence(selectedUserId, workDate);
        setAbsentDates((prev) => new Set(prev).add(workDate));
        if (navigator.vibrate) navigator.vibrate(30);
        success('Marked absent ✓');
      }
    } catch (err) {
      handleError(err, isAbsent ? 'Could not remove absence.' : 'Could not mark absent.');
    } finally {
      setAbsencePending(null);
    }
  };

  const refresh = useCallback(() => {
    if (selectedUserId === null) return Promise.resolve();
    return loadWeek(selectedUserId, weekFrom, weekTo);
  }, [loadWeek, selectedUserId, weekFrom, weekTo]);

  const handlePrev = () => setWeekFrom((from) => addDays(from, -7));
  const handleNext = () => setWeekFrom((from) => addDays(from, 7));

  const openAdd = () => {
    const today = todayWorkDate();
    setAddWorkDate(today >= weekFrom && today <= weekTo ? today : weekFrom);
    setAddStartTime('');
    setAddEndTime('');
    setAddNote('');
    setAddOpen(true);
  };

  const handleAddSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (adding || selectedUserId === null) return;
    setAdding(true);
    try {
      await apiClient.adminCreateEntry(selectedUserId, {
        workDate: addWorkDate,
        startTime: addStartTime,
        endTime: addEndTime,
        note: addNote.trim() || undefined,
      });
      setAddOpen(false);
      if (navigator.vibrate) navigator.vibrate(30);
      success('Entry added ✓');
      await refresh();
    } catch (err) {
      handleError(err, 'Could not add entry.');
    } finally {
      setAdding(false);
    }
  };

  const openEdit = (entry: Entry) => {
    setEditId(entry.id);
    setEditIsOpen(entry.endAt === null);
    setEditWorkDate(entry.workDate);
    setEditStartTime(formatTimeInput(entry.startAt));
    setEditEndTime(entry.endAt === null ? '' : formatTimeInput(entry.endAt));
    setEditNote(entry.note ?? '');
    setEditOpen(true);
  };

  const handleEditSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (editing || selectedUserId === null) return;
    setEditing(true);
    try {
      await apiClient.adminPatchEntry(selectedUserId, editId, {
        workDate: editWorkDate,
        startTime: editStartTime,
        endTime: editEndTime,
        note: editNote.trim(),
      });
      setEditOpen(false);
      if (navigator.vibrate) navigator.vibrate(30);
      success('Entry updated ✓');
      await refresh();
    } catch (err) {
      handleError(err, 'Could not update entry.');
    } finally {
      setEditing(false);
    }
  };

  const handleDelete = async () => {
    if (deleting || selectedUserId === null) return;
    setDeleting(true);
    try {
      await apiClient.adminDeleteEntry(selectedUserId, delId);
      setDelOpen(false);
      if (navigator.vibrate) navigator.vibrate(30);
      success('Entry deleted ✓');
      await refresh();
    } catch (err) {
      handleError(err, 'Could not delete entry.');
    } finally {
      setDeleting(false);
    }
  };

  const selectedUser = users.find((user) => user.id === selectedUserId) ?? null;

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
              to="/admin/users"
              className="inline-flex min-h-[48px] items-center text-base font-semibold text-green-800 hover:underline"
            >
              Users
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
        <h1 className="mb-4 text-2xl font-bold text-slate-900">Entries</h1>

        {usersLoading && users.length === 0 ? (
          <div className="flex h-32 items-center justify-center text-base text-slate-500">Loading…</div>
        ) : usersFailed ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center">
            <p className="text-base text-red-800">{usersFailed}</p>
            <BigButton onClick={() => void loadUsers()} variant="outline" className="mt-4">
              Try again
            </BigButton>
          </div>
        ) : users.length === 0 ? (
          <div className="flex h-40 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-4 text-center">
            <p className="text-base text-slate-600">No users yet.</p>
          </div>
        ) : (
          <>
            <div className="mb-4">
              <label htmlFor="entries-user" className="mb-1 block text-base font-semibold text-slate-800">
                User
              </label>
              <select
                id="entries-user"
                value={selectedUserId ?? ''}
                onChange={(event) => setSelectedUserId(Number(event.target.value))}
                className={SELECT_CLASSES}
              >
                {users.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.name}
                    {user.isActive ? '' : ' (inactive)'}
                  </option>
                ))}
              </select>
            </div>

            <p className="mb-4 text-base text-slate-600">
              Retroactive changes are admin-only. Edits are marked modified.
            </p>

            {selectedUser ? (
              <div className="mb-4">
                <h2 className="text-xl font-bold text-slate-900">{selectedUser.name}</h2>
                <p className="text-base text-slate-600">{formatDurationMinutes(totalMinutes)} this week</p>
              </div>
            ) : null}

            <WeekNav from={weekFrom} to={weekTo} onPrev={handlePrev} onNext={handleNext} />

            <div className="mt-4 space-y-3">
              {loading ? (
                <div className="flex h-32 items-center justify-center text-base text-slate-500">Loading…</div>
              ) : loadError ? (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center">
                  <p className="text-base text-red-800">{loadError}</p>
                  <BigButton onClick={() => void refresh()} variant="outline" className="mt-4">
                    Try again
                  </BigButton>
                </div>
              ) : entries.length === 0 ? (
                <div className="flex h-40 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-4 text-center">
                  <p className="text-base text-slate-600">No hours this week yet.</p>
                </div>
              ) : (
                entries.map((entry) => (
                  <EntryRow
                    key={entry.id}
                    entry={entry}
                    onEdit={() => openEdit(entry)}
                    onDelete={() => {
                      setDelId(entry.id);
                      setDelOpen(true);
                    }}
                  />
                ))
              )}
            </div>

            <div className="mt-6">
              <BigButton onClick={openAdd} variant="primary" disabled={selectedUserId === null}>
                + Add entry
              </BigButton>
            </div>

            {selectedUser ? (
              <section className="mt-6" aria-labelledby="absences-heading">
                <h2 id="absences-heading" className="text-xl font-bold text-slate-900">
                  Absences
                </h2>
                <p className="mb-3 text-base text-slate-600">
                  Admin-only. Marking a day absent does not change hours or pay.
                </p>
                {absencesLoading ? (
                  <div className="flex h-16 items-center justify-center text-base text-slate-500">
                    Loading…
                  </div>
                ) : absencesError ? (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center">
                    <p className="text-base text-red-800">{absencesError}</p>
                    <BigButton
                      onClick={() => {
                        if (selectedUserId !== null) {
                          void loadAbsences(selectedUserId, weekFrom, weekTo);
                        }
                      }}
                      variant="outline"
                      className="mt-4"
                    >
                      Try again
                    </BigButton>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {Array.from({ length: 7 }, (_, index) => addDays(weekFrom, index)).map((day) => {
                      const isAbsent = absentDates.has(day);
                      const isPending = absencePending === day;
                      const dayNumber = Number(day.slice(8, 10));
                      return (
                        <button
                          key={day}
                          type="button"
                          aria-pressed={isAbsent}
                          disabled={absencePending !== null}
                          onClick={() => void toggleAbsence(day)}
                          className={`flex min-h-[64px] flex-col items-center justify-center rounded-xl border-2 px-2 text-base font-semibold disabled:opacity-60 ${
                            isAbsent
                              ? 'border-amber-600 bg-amber-100 text-amber-900'
                              : 'border-slate-300 bg-white text-slate-800'
                          }`}
                        >
                          <span>
                            {formatWeekday(day)} {dayNumber}
                          </span>
                          <span className="text-sm font-normal">
                            {isPending ? 'Saving…' : isAbsent ? 'Absent ✓' : 'Mark absent'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            ) : null}
          </>
        )}

        <ToastContainer toasts={toasts} onDismiss={dismiss} />

        <Sheet
          open={addOpen}
          onClose={() => {
            if (!adding) setAddOpen(false);
          }}
          title="Add entry"
        >
          <form onSubmit={(event) => void handleAddSubmit(event)}>
            <Field label="Date" type="date" value={addWorkDate} onChange={setAddWorkDate} required />
            <Field label="Start time" type="time" value={addStartTime} onChange={setAddStartTime} required />
            <Field label="End time" type="time" value={addEndTime} onChange={setAddEndTime} required />
            <Field
              label="Note (optional)"
              type="text"
              value={addNote}
              onChange={setAddNote}
              placeholder="e.g. Client visit"
              maxLength={500}
            />
            <div className="mt-2 flex flex-col gap-2">
              <BigButton type="submit" disabled={adding}>
                {adding ? 'Saving…' : 'Save'}
              </BigButton>
              <BigButton variant="outline" onClick={() => setAddOpen(false)} disabled={adding}>
                Cancel
              </BigButton>
            </div>
          </form>
        </Sheet>

        <Sheet
          open={editOpen}
          onClose={() => {
            if (!editing) setEditOpen(false);
          }}
          title="Edit entry"
        >
          <form onSubmit={(event) => void handleEditSubmit(event)}>
            {editIsOpen ? (
              <p className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-base text-amber-900">
                This entry is open. Set an end time to close it.
              </p>
            ) : null}
            <Field label="Date" type="date" value={editWorkDate} onChange={setEditWorkDate} required />
            <Field label="Start time" type="time" value={editStartTime} onChange={setEditStartTime} required />
            <Field label="End time" type="time" value={editEndTime} onChange={setEditEndTime} required />
            <Field
              label="Note (optional)"
              type="text"
              value={editNote}
              onChange={setEditNote}
              placeholder="e.g. Client visit"
              maxLength={500}
            />
            <div className="mt-2 flex flex-col gap-2">
              <BigButton type="submit" disabled={editing}>
                {editing ? 'Saving…' : 'Save changes'}
              </BigButton>
              <BigButton variant="outline" onClick={() => setEditOpen(false)} disabled={editing}>
                Cancel
              </BigButton>
            </div>
          </form>
        </Sheet>

        <Sheet
          open={delOpen}
          onClose={() => {
            if (!deleting) setDelOpen(false);
          }}
          title="Delete this entry?"
        >
          <p className="mb-6 text-base text-slate-700">This can&apos;t be undone.</p>
          <div className="flex flex-col gap-2">
            <BigButton onClick={() => void handleDelete()} variant="danger" disabled={deleting}>
              {deleting ? 'Deleting…' : 'Delete'}
            </BigButton>
            <BigButton onClick={() => setDelOpen(false)} variant="outline" disabled={deleting}>
              Cancel
            </BigButton>
          </div>
        </Sheet>
      </main>
    </div>
  );
}
