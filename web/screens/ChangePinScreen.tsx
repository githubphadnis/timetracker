import { useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { apiClient, errorMessage, isApiError, retryAfterSeconds } from '../lib/api.js';
import { formatWait } from '../lib/format.js';
import { useSession } from '../lib/useSession.js';
import type { AuthContext } from '../components/AuthGate.tsx';
import { PinPad } from '../components/PinPad.tsx';
import { ToastContainer, useToasts } from '../components/Toast.tsx';

type Step = 'current' | 'new' | 'confirm';

const STEP_LABELS: Record<Step, string> = {
  current: '1 of 3 · Enter current PIN',
  new: '2 of 3 · Choose a new PIN',
  confirm: '3 of 3 · Re-enter new PIN',
};

const FORCED_STEP_LABELS: Record<Step, string> = {
  current: '1 of 3 · Enter the PIN you were given',
  new: '2 of 3 · Choose your own PIN',
  confirm: '3 of 3 · Re-enter your own PIN',
};

export default function ChangePinScreen() {
  const navigate = useNavigate();
  const { logout } = useSession();
  const { user, setPinChanged } = useOutletContext<AuthContext>();
  const { toasts, error, dismiss } = useToasts();
  const forced = user.mustChangePin;

  const [step, setStep] = useState<Step>('current');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [entry, setEntry] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [shake, setShake] = useState(false);

  const fail = (message: string, nextStep: Step, clearNewPin = false) => {
    setEntry('');
    setStep(nextStep);
    if (clearNewPin) setNewPin('');
    setShake(true);
    window.setTimeout(() => setShake(false), 450);
    error(message);
  };

  const handleSubmit = async (value: string) => {
    if (submitting) return;

    if (step === 'current') {
      setCurrentPin(value);
      setEntry('');
      setStep('new');
      return;
    }

    if (step === 'new') {
      if (value === currentPin) {
        fail('Choose a PIN different from your current one.', 'new');
        return;
      }
      setNewPin(value);
      setEntry('');
      setStep('confirm');
      return;
    }

    if (value !== newPin) {
      fail("PINs didn't match. Try the new PIN again.", 'confirm');
      return;
    }

    setSubmitting(true);
    try {
      await apiClient.changePin(currentPin, newPin);
      setPinChanged();
      navigate('/', { replace: true, state: { flash: forced ? 'Your PIN is set ✓' : 'PIN changed ✓' } });
    } catch (err) {
      if (isApiError(err)) {
        if (err.status === 401 && err.code === 'UNAUTHORIZED') {
          void logout();
          return;
        }
        if (err.status === 423 || err.code === 'LOCKED_OUT') {
          setCurrentPin('');
          setNewPin('');
          fail(`Too many tries. Wait ${formatWait(retryAfterSeconds(err.details))}.`, 'current', true);
          return;
        }
        if (err.status === 429 || err.code === 'TOO_MANY_REQUESTS') {
          setCurrentPin('');
          setNewPin('');
          fail(`Too many tries. Wait ${formatWait(retryAfterSeconds(err.details))}.`, 'current', true);
          return;
        }
        if (err.status === 401) {
          setCurrentPin('');
          setNewPin('');
          fail("That PIN didn't work. Try again.", 'current', true);
          return;
        }
        if (err.status === 400) {
          fail(errorMessage(err, 'Choose a different PIN.'), 'new', true);
          return;
        }
      }
      error(errorMessage(err, 'Could not change PIN. Try again.'));
      setEntry('');
    } finally {
      setSubmitting(false);
    }
  };

  const stepLabels = forced ? FORCED_STEP_LABELS : STEP_LABELS;

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 px-4 pt-[calc(1.5rem_+_env(safe-area-inset-top))] pb-[calc(1.5rem_+_env(safe-area-inset-bottom))]">
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col">
        <div className="flex min-h-[48px] items-center justify-between gap-3">
          {forced ? null : (
            <Link
              to="/"
              className="inline-flex min-h-[48px] items-center text-base font-semibold text-green-800 hover:underline"
            >
              ← Back
            </Link>
          )}
          <h1 className={`text-lg font-bold text-slate-900 ${forced ? 'w-full text-center text-xl' : ''}`}>
            {forced ? 'Choose your own PIN' : 'Change PIN'}
          </h1>
        </div>

        {forced ? (
          <p className="mt-3 text-center text-base text-slate-600">
            Enter the PIN you were given, then choose a new 4-digit PIN only you know.
          </p>
        ) : null}

        <div className="flex flex-1 flex-col justify-center py-2">
          <div
            className={`rounded-2xl bg-white p-3 shadow-sm sm:p-4 ${shake ? 'animate-pin-shake' : ''}`}
          >
            <PinPad
              label={stepLabels[step]}
              value={entry}
              onChange={setEntry}
              onSubmit={(value) => void handleSubmit(value)}
              disabled={submitting}
            />
          </div>
        </div>

        <ToastContainer toasts={toasts} onDismiss={dismiss} />
      </div>
    </div>
  );
}
