import { useCallback } from 'react';

interface PinPadProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (pin: string) => void;
  disabled?: boolean;
  label?: string;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'] as const;

export function PinPad({ value, onChange, onSubmit, disabled = false, label = 'PIN' }: PinPadProps) {
  const press = useCallback(
    (digit: string) => {
      if (disabled || value.length >= 4) return;
      const next = value + digit;
      onChange(next);
      if (next.length === 4) {
        window.setTimeout(() => onSubmit(next), 50);
      }
    },
    [value, disabled, onChange, onSubmit],
  );

  const backspace = useCallback(() => {
    if (disabled || value.length === 0) return;
    onChange(value.slice(0, -1));
  }, [value, disabled, onChange]);

  return (
    <div className="flex flex-col gap-4">
      <div id="pin-label" className="text-center text-base font-semibold text-slate-700">
        {label}
      </div>
      <div className="mb-2 flex justify-center gap-3" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className={`flex h-9 w-9 items-center justify-center rounded-full text-lg font-bold transition-colors ${
              i < value.length ? 'bg-green-700 text-white' : 'bg-slate-200 text-slate-500'
            }`}
          >
            {i < value.length ? '•' : ''}
          </div>
        ))}
      </div>
      <div
        className="mx-auto grid w-full max-w-[300px] grid-cols-3 gap-3"
        role="group"
        aria-labelledby="pin-label"
      >
        {KEYS.map((key, idx) => {
          if (key === '') return <div key={idx} aria-hidden="true" />;
          const isBackspace = key === '⌫';
          return (
            <button
              key={idx}
              type="button"
              onClick={() => (isBackspace ? backspace() : press(key))}
              disabled={disabled || (isBackspace && value.length === 0)}
              aria-label={isBackspace ? 'Delete last digit' : key}
              className={`flex min-h-[68px] select-none items-center justify-center rounded-xl text-2xl font-semibold shadow-sm transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-600 disabled:opacity-50 ${
                isBackspace
                  ? 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                  : 'border border-slate-300 bg-white text-slate-900 hover:bg-slate-50 active:bg-slate-100'
              }`}
            >
              {key}
            </button>
          );
        })}
      </div>
    </div>
  );
}
