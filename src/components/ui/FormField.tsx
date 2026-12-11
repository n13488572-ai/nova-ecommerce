import React, { useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

interface BaseFieldProps {
  label: string;
  error?: string | null;
  hint?: string;
  id?: string;
  required?: boolean;
}

interface TextFieldProps
  extends BaseFieldProps,
    Omit<React.InputHTMLAttributes<HTMLInputElement>, 'id'> {}

export function TextField({
  label,
  error,
  hint,
  id,
  required,
  className = '',
  ...rest
}: TextFieldProps) {
  const autoId = useId();
  const fieldId = id || autoId;
  const errId = `${fieldId}-error`;
  const hintId = `${fieldId}-hint`;

  return (
    <div>
      <label htmlFor={fieldId} className="block text-xs font-medium text-[#3F3B36] mb-1.5">
        {label}
        {required && <span className="text-[#8C857B] ml-0.5">*</span>}
      </label>
      <input
        id={fieldId}
        required={required}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error ? errId : hint ? hintId : undefined}
        className={`w-full px-4 py-2.5 border text-sm bg-white text-[#141311] placeholder:text-[#9A948B] rounded-xl transition-colors ${
          error
            ? 'border-rose-700 focus:border-rose-700'
            : 'border-[#DED8CE] focus:border-[#141311]'
        } ${className}`}
        {...rest}
      />
      {error ? (
        <p id={errId} role="alert" className="mt-1.5 text-xs text-rose-700">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="mt-1.5 text-[11px] text-[#6E6961]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

interface PasswordFieldProps
  extends BaseFieldProps,
    Omit<React.InputHTMLAttributes<HTMLInputElement>, 'id' | 'type'> {}

export function PasswordField({
  label,
  error,
  hint,
  id,
  required,
  className = '',
  ...rest
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  const autoId = useId();
  const fieldId = id || autoId;
  const errId = `${fieldId}-error`;
  const hintId = `${fieldId}-hint`;

  return (
    <div>
      <label htmlFor={fieldId} className="block text-xs font-medium text-[#3F3B36] mb-1.5">
        {label}
        {required && <span className="text-[#8C857B] ml-0.5">*</span>}
      </label>
      <div className="relative">
        <input
          id={fieldId}
          type={visible ? 'text' : 'password'}
          required={required}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? errId : hint ? hintId : undefined}
          className={`w-full pl-4 pr-11 py-2.5 border text-sm bg-white text-[#141311] placeholder:text-[#9A948B] rounded-xl transition-colors ${
            error
              ? 'border-rose-700 focus:border-rose-700'
              : 'border-[#DED8CE] focus:border-[#141311]'
          } ${className}`}
          {...rest}
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[#6E6961] hover:text-[#141311] hover:bg-[#F2EFEA] transition-colors cursor-pointer"
        >
          {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
      {error ? (
        <p id={errId} role="alert" className="mt-1.5 text-xs text-rose-700">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="mt-1.5 text-[11px] text-[#6E6961]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
