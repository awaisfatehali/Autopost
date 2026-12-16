"use client";

import { createContext, useContext, type ReactNode } from "react";

export type WorkspaceRole = "admin" | "viewer";

const RoleContext = createContext<WorkspaceRole>("viewer");

export function RoleProvider({ role, children }: { role: WorkspaceRole; children: ReactNode }) {
  return <RoleContext.Provider value={role}>{children}</RoleContext.Provider>;
}

export function useRole(): WorkspaceRole {
  return useContext(RoleContext);
}
