"use client";

import { useId, type FocusEvent, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes, type InputHTMLAttributes } from "react";

function keepVisible(event: FocusEvent<HTMLElement>): void {
  if (window.matchMedia("(max-width: 899px)").matches) {
    event.currentTarget.scrollIntoView({ block: "nearest" });
  }
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: (props: { id: string; describedBy?: string; invalid: boolean }) => ReactNode;
}) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({ id, describedBy, invalid: Boolean(error) })}
      {error ? <span id={errorId} className="field-error">{error}</span> : null}
      {hint ? <span id={hintId} className="field-hint">{hint}</span> : null}
    </div>
  );
}

export function TextField({
  label,
  hint,
  error,
  ...props
}: { label: string; hint?: string; error?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(field) => (
        <input
          {...props}
          id={field.id}
          aria-describedby={field.describedBy}
          aria-invalid={field.invalid || undefined}
          onFocus={(event) => { keepVisible(event); props.onFocus?.(event); }}
        />
      )}
    </Field>
  );
}

export function TextArea({
  label,
  hint,
  error,
  ...props
}: { label: string; hint?: string; error?: string } & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(field) => (
        <textarea
          {...props}
          id={field.id}
          aria-describedby={field.describedBy}
          aria-invalid={field.invalid || undefined}
          onFocus={(event) => { keepVisible(event); props.onFocus?.(event); }}
        />
      )}
    </Field>
  );
}

export function SelectField({
  label,
  hint,
  error,
  children,
  ...props
}: { label: string; hint?: string; error?: string; children: ReactNode } & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(field) => (
        <select
          {...props}
          id={field.id}
          aria-describedby={field.describedBy}
          aria-invalid={field.invalid || undefined}
          onFocus={(event) => { keepVisible(event); props.onFocus?.(event); }}
        >
          {children}
        </select>
      )}
    </Field>
  );
}

export function Checkbox({ label, ...props }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="choice">
      <input type="checkbox" {...props} />
      <span>{label}</span>
    </label>
  );
}

export function Radio({ label, ...props }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="choice">
      <input type="radio" {...props} />
      <span>{label}</span>
    </label>
  );
}

export function Switch({ label, ...props }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" {...props} />
      <span className="switch-ui" aria-hidden="true" />
      <span>{label}</span>
    </label>
  );
}
