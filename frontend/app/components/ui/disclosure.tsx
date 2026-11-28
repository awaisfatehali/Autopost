"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

export function Accordion({
  title,
  meta,
  children,
  defaultOpen = false,
}: {
  title: string;
  meta?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  return (
    <div className="acc">
      <h3>
        <button type="button" className="acc-btn" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((value) => !value)}>
          <ChevronDown aria-hidden="true" size={16} className={open ? "chev is-open" : "chev"} />
          <span>{title}</span>
          {meta}
        </button>
      </h3>
      <div id={panelId} role="region" inert={open ? undefined : true} className={open ? "acc-panel is-open" : "acc-panel"}>
        <div>
          <div className="acc-body">{children}</div>
        </div>
      </div>
    </div>
  );
}

export function Tabs({
  label,
  tabs,
  kind = "tabs",
  extra,
}: {
  label: string;
  kind?: "tabs" | "segment";
  extra?: ReactNode;
  tabs: { id: string; label: string; panel: ReactNode }[];
}) {
  const [current, setCurrent] = useState(tabs[0]?.id ?? "");
  const active = tabs.find((tab) => tab.id === current) ?? tabs[0];
  return (
    <div className="stack">
      <div className="row spread">
      <div role="tablist" aria-label={label} className={kind === "segment" ? "segment" : "tabs"}>
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            className="tab"
            id={`tab-${tab.id}`}
            aria-selected={tab.id === active?.id}
            aria-controls={`panel-${tab.id}`}
            tabIndex={tab.id === active?.id ? 0 : -1}
            onClick={() => setCurrent(tab.id)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
              event.preventDefault();
              const next = event.key === "ArrowRight" ? index + 1 : index - 1;
              const wrapped = (next + tabs.length) % tabs.length;
              const item = tabs[wrapped];
              if (item) setCurrent(item.id);
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {extra}
      </div>
      {active ? (
        <div role="tabpanel" id={`panel-${active.id}`} aria-labelledby={`tab-${active.id}`}>
          {active.panel}
        </div>
      ) : null}
    </div>
  );
}
