import { BigButton } from './BigButton.tsx';

interface StatusCardProps {
  status: 'clocked-in' | 'not-clocked-in';
  since?: string;
  duration?: string;
  onClockIn: () => void;
  onClockOut: () => void;
  disabledIn?: boolean;
  disabledOut?: boolean;
  inReason?: string;
  outReason?: string;
}

export function StatusCard({
  status,
  since,
  duration,
  onClockIn,
  onClockOut,
  disabledIn = false,
  disabledOut = false,
  inReason = 'Already clocked in',
  outReason = 'Not clocked in yet',
}: StatusCardProps) {
  const clockedIn = status === 'clocked-in';

  return (
    <section
      aria-label="Work status"
      aria-live="polite"
      className="rounded-2xl border border-slate-200 bg-white px-4 py-6 shadow-sm"
    >
      <div className="mb-6 text-center">
        <h2 className={`text-2xl font-bold ${clockedIn ? 'text-green-800' : 'text-slate-700'}`}>
          {clockedIn ? 'Clocked in' : 'Not clocked in'}
        </h2>
        {clockedIn && since && (
          <p className="mt-2 text-base text-slate-700">
            Since <span className="font-semibold text-slate-900">{since}</span>
            {duration ? (
              <>
                {' · '}
                <span className="font-bold text-slate-900">{duration}</span>
              </>
            ) : null}
          </p>
        )}
      </div>

      <div className="space-y-4">
        <div>
          <BigButton onClick={onClockIn} disabled={disabledIn} variant="primary">
            In
          </BigButton>
          {disabledIn ? (
            <p className="mt-2 text-center text-sm font-medium text-slate-600">{inReason}</p>
          ) : null}
        </div>
        <div>
          <BigButton onClick={onClockOut} disabled={disabledOut} variant="danger">
            Out
          </BigButton>
          {disabledOut ? (
            <p className="mt-2 text-center text-sm font-medium text-slate-600">{outReason}</p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
