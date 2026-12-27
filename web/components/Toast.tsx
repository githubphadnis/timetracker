import { useEffect, useState, useCallback } from 'react';

interface ToastItem {
  id: string;
  kind: 'success' | 'error';
  message: string;
}

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  return (
    <div
      className="pointer-events-none fixed bottom-[calc(1rem_+_env(safe-area-inset-bottom))] left-1/2 z-[60] flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 flex-col gap-2 sm:bottom-[calc(1.5rem_+_env(safe-area-inset-bottom))]"
      aria-live="polite"
      aria-atomic="false"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          onClick={() => onDismiss(t.id)}
          className={`pointer-events-auto rounded-xl px-4 py-3 text-center text-base font-semibold text-white shadow-lg ${
            t.kind === 'success' ? 'border border-green-500 bg-green-700' : 'border border-red-500 bg-red-700'
          }`}
          role={t.kind === 'error' ? 'alert' : 'status'}
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}

export function useToasts() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((ts) => ts.filter((t) => t.id !== id));
  }, []);

  const success = useCallback(
    (message: string, duration = 2500) => {
      const id = crypto.randomUUID();
      setToasts((ts) => [...ts, { id, kind: 'success', message }]);
      window.setTimeout(() => dismiss(id), duration);
      return id;
    },
    [dismiss],
  );

  const error = useCallback(
    (message: string, duration = 4000) => {
      const id = crypto.randomUUID();
      setToasts((ts) => [...ts, { id, kind: 'error', message }]);
      window.setTimeout(() => dismiss(id), duration);
      return id;
    },
    [dismiss],
  );

  useEffect(() => {
    const hasError = toasts.some((t) => t.kind === 'error');
    if (hasError && navigator.vibrate) navigator.vibrate([200, 100, 200]);
  }, [toasts]);

  return { toasts, success, error, dismiss };
}
