import { useId } from 'react';

interface FieldProps {
  label: string;
  type?: 'text' | 'date' | 'time' | 'textarea';
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  id?: string;
  maxLength?: number;
  inputMode?: 'text' | 'decimal' | 'numeric';
}

const CONTROL_CLASSES =
  'w-full min-h-[64px] rounded-xl border-2 border-slate-300 bg-white px-4 text-lg text-slate-900 ' +
  'placeholder:text-slate-400 focus:border-green-700 focus:outline-none focus:ring-2 focus:ring-green-300 ' +
  'disabled:bg-slate-100 disabled:text-slate-500';

export function Field({
  label,
  type = 'text',
  value,
  onChange,
  placeholder,
  disabled = false,
  required = false,
  id,
  maxLength,
  inputMode,
}: FieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;

  return (
    <div className="mb-4">
      <label htmlFor={fieldId} className="mb-1 block text-base font-semibold text-slate-800">
        {label}
        {required ? <span aria-hidden="true"> *</span> : null}
      </label>
      {type === 'textarea' ? (
        <textarea
          id={fieldId}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          required={required}
          maxLength={maxLength}
          rows={3}
          className={`${CONTROL_CLASSES} min-h-[112px] py-3`}
        />
      ) : (
        <input
          id={fieldId}
          type={type}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          required={required}
          maxLength={maxLength}
          inputMode={inputMode}
          className={CONTROL_CLASSES}
        />
      )}
    </div>
  );
}
