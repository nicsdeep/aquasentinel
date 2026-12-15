"use client";

import { Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { WORKSPACES, useWorkspacePreview, type Workspace } from "@/lib/auth/workspace-preview";
import { cn } from "@/lib/cn";

/** Compact Switch Workspace list for the platform administrator (preview only: no role change, no writes). */
export function WorkspaceSwitch({ onPicked }: { onPicked: () => void }) {
  const router = useRouter();
  const { preview, setPreview } = useWorkspacePreview();
  const current: Workspace = preview ?? "admin";

  return (
    <div role="radiogroup" aria-label="Switch workspace" className="grid gap-1">
      {WORKSPACES.map((w) => (
        <button
          key={w.key}
          type="button"
          role="radio"
          aria-checked={current === w.key}
          onClick={() => {
            setPreview(w.key === "admin" ? null : w.key);
            router.push("/dashboard");
            onPicked();
          }}
          className={cn(
            "flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors",
            current === w.key ? "bg-info-soft" : "hover:bg-surface-muted",
          )}
        >
          <span className="grid size-5 shrink-0 place-items-center">
            {current === w.key && <Check className="size-4 text-accent" aria-hidden />}
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-ink">{w.label}</span>
            <span className="block text-xs text-ink-muted">{w.hint}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
