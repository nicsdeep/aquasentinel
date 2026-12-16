"use client";

import { createContext, useContext } from "react";

/** Shell-level dialogs any screen can open (routine check and report a problem). */
export interface ShellActions {
  openReport: () => void;
  openRoutine: () => void;
}

export const ShellContext = createContext<ShellActions | null>(null);

export function useShell() {
  const ctx = useContext(ShellContext);
  if (!ctx) throw new Error("useShell must be used inside the app shell");
  return ctx;
}
