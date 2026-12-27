import { type ButtonHTMLAttributes, type ReactNode } from 'react';

interface BigButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  disabled?: boolean;
  variant?: 'primary' | 'danger' | 'outline';
}

const BASE =
  'w-full min-h-[72px] px-4 rounded-xl font-bold text-lg shadow-sm transition-colors active:scale-[0.98] ' +
  'focus:outline-none focus-visible:ring-4 focus-visible:ring-green-300 ' +
  'disabled:opacity-60 disabled:pointer-events-none';

const VARIANTS: Record<NonNullable<BigButtonProps['variant']>, string> = {
  primary: 'bg-green-700 text-white border-2 border-green-800 hover:bg-green-800',
  danger: 'bg-red-700 text-white border-2 border-red-800 hover:bg-red-800',
  outline: 'bg-white text-slate-900 border-2 border-slate-900 hover:bg-slate-100',
};

export function BigButton({
  children,
  disabled = false,
  variant = 'primary',
  className = '',
  type = 'button',
  ...props
}: BigButtonProps) {
  return (
    <button
      type={type}
      className={`${BASE} ${VARIANTS[variant]} ${className}`}
      disabled={disabled}
      {...props}
    >
      {children}
    </button>
  );
}
