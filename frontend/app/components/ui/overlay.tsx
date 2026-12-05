"use client";

import { Info, TriangleAlert, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { menuStep } from "../../lib/crawl-display";

export function Dialog({
  open,
  title,
  onClose,
  children,
  className = "",
  role = "dialog",
  live,
  dismissible = true,
  hideTitle = false,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  role?: "dialog" | "alertdialog" | "status";
  live?: "polite" | "assertive";
  dismissible?: boolean;
  hideTitle?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={className.length > 0 ? `dialog ${className}` : "dialog"}
      role={role}
      aria-labelledby={titleId}
      aria-live={live}
      aria-modal="true"
      onCancel={(event) => {
        if (!dismissible) event.preventDefault();
      }}
      onClose={onClose}
      onClick={(event) => {
        if (dismissible && event.target === event.currentTarget) onClose();
      }}
    >
      <div className="stack">
        <h2 id={titleId} className={hideTitle ? "sr-only" : undefined}>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

export function Drawer({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="drawer"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="stack">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="drawer-close" aria-label="Close" onClick={onClose}>
            <X aria-hidden="true" size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function Menu({ label, items }: { label: string; items: { id: string; label: string; href?: string; onSelect: () => void }[] }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  return (
    <div className="menu-wrap">
      <button
        ref={buttonRef}
        type="button"
        className="btn btn-secondary"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        {label}
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          className="menu"
          onKeyDown={(event) => {
            const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("[role='menuitem']"));
            const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
            const step = menuStep(index, event.key, buttons.length);
            if (step.close) {
              event.preventDefault();
              setOpen(false);
              buttonRef.current?.focus();
              return;
            }
            if (step.index !== undefined) {
              event.preventDefault();
              buttons[step.index]?.focus();
            }
          }}
        >
          {items.map((item, index) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              autoFocus={index === 0}
              onClick={() => {
                item.onSelect();
                setOpen(false);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function ToastRegion({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  if (message.length === 0) return null;
  return (
    <div className="toast-region">
      <div className="toast" role="status">
        <p>{message}</p>
        <button type="button" className="btn btn-quiet" onClick={onDismiss} style={{ color: "inherit" }}>Dismiss</button>
      </div>
    </div>
  );
}

export function Notice({ tone, title, children }: { tone: "info" | "warning" | "error"; title: string; children: ReactNode }) {
  const Icon = tone === "info" ? Info : TriangleAlert;
  return (
    <div className={tone === "info" ? "notice" : `notice is-${tone}`} role={tone === "error" ? "alert" : "status"}>
      <Icon aria-hidden="true" size={18} />
      <p>
        <strong>{title}</strong>
        {children}
      </p>
    </div>
  );
}

export function Tooltip({ label, text }: { label: string; text: string }) {
  const id = useId();
  return (
    <span className="tip">
      <button type="button" className="btn btn-quiet" aria-describedby={id}>{label}</button>
      <span role="tooltip" id={id} className="tip-bubble">{text}</span>
    </span>
  );
}
