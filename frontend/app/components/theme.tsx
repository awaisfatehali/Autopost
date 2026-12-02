"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";

export const THEME_KEY = "client-seo-theme";
export type ThemeName = "light" | "dark";

function subscribe(onChange: () => void): () => void {
  window.addEventListener("client-seo-theme", onChange);
  return () => window.removeEventListener("client-seo-theme", onChange);
}

export function readTheme(): ThemeName {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function applyTheme(theme: ThemeName): void {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(THEME_KEY, theme);
  window.dispatchEvent(new Event("client-seo-theme"));
}

export function toggleTheme(): ThemeName {
  const next = readTheme() === "dark" ? "light" : "dark";
  applyTheme(next);
  return next;
}

export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, readTheme, () => "light" as ThemeName);
  const dark = theme === "dark";
  return (
    <button type="button" className="btn btn-secondary btn-sm ops-icon-btn" aria-pressed={dark} aria-label={dark ? "Switch to light theme" : "Switch to dark theme"} onClick={() => toggleTheme()}>
      {dark ? <Sun aria-hidden="true" size={16} /> : <Moon aria-hidden="true" size={16} />}
    </button>
  );
}
