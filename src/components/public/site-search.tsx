"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { ChevronRight, Search, X } from "lucide-react";
import { SITE_SEARCH_SUGGESTIONS, searchSite, type SiteSearchEntry } from "@/lib/site/search";
import { cn } from "@/lib/cn";

/**
 * Search box with suggestions over the built-in public index (combobox pattern: arrow keys move, Enter opens,
 * Escape closes). Used inline in the laptop header and inside the phone search panel.
 */
function SearchCombobox({ autoFocus, onDone, className }: { autoFocus?: boolean; onDone?: () => void; className?: string }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const listId = useId();

  const term = q.trim();
  const results: SiteSearchEntry[] = term ? searchSite(term) : SITE_SEARCH_SUGGESTIONS;
  const active = Math.min(cursor, Math.max(results.length - 1, 0));
  const showList = open && (results.length > 0 || term !== "");

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  function go(entry: SiteSearchEntry) {
    setOpen(false);
    setQ("");
    onDone?.();
    router.push(entry.href);
  }

  return (
    <div ref={ref} className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-lp-body" aria-hidden />
      <input
        type="search"
        value={q}
        autoFocus={autoFocus}
        onChange={(e) => {
          setQ(e.target.value);
          setCursor(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setCursor(Math.min(active + 1, results.length - 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setCursor(Math.max(active - 1, 0)); }
          if (e.key === "Enter" && results[active]) { e.preventDefault(); go(results[active]); }
          if (e.key === "Escape") {
            if (open) { e.stopPropagation(); setOpen(false); }
          }
        }}
        placeholder="Search"
        aria-label="Search the website"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={showList && results[active] ? `${listId}-${active}` : undefined}
        className="h-11 w-full rounded-lg border border-[#d5e2e8] bg-white pl-10 pr-3 text-[15px] text-lp-ink outline-none transition-colors placeholder:text-lp-body/80 hover:border-lp-blue/40 focus:border-lp-blue focus:ring-2 focus:ring-lp-cyan/25 [&::-webkit-search-cancel-button]:hidden"
      />
      {showList && (
        <div className="absolute right-0 top-full z-40 mt-2 w-full min-w-[18rem] overflow-hidden rounded-xl border border-[#e3edf2] bg-white shadow-lg">
          {!term && <p className="px-4 pb-1 pt-3 text-xs font-semibold uppercase tracking-[0.12em] text-lp-body">Suggestions</p>}
          {results.length === 0 ? (
            <p className="px-4 py-3 text-[15px] text-lp-body" role="status">
              Nothing matches “{term}”.
            </p>
          ) : (
            <ul id={listId} role="listbox" aria-label="Search results">
              {results.map((r, i) => (
                <li
                  key={r.href}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setCursor(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => go(r)}
                  className={cn("flex min-h-12 cursor-pointer items-center gap-3 border-b border-[#eef3f6] px-4 py-2 last:border-0", i === active && "bg-lp-band")}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium text-lp-ink">{r.label}</span>
                    <span className="block truncate text-[13px] text-lp-body">{r.page}</span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-lp-body/60" aria-hidden />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** Laptop: an always-visible search field. */
export function SiteSearchField({ className }: { className?: string }) {
  return <SearchCombobox className={className} />;
}

/** Phone and tablet: a search icon that opens a panel under the header. */
export function SiteSearchButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        onClick={() => setOpen((o) => !o)}
        className={cn("grid size-11 place-items-center rounded-lg text-lp-ink transition-colors hover:bg-lp-band", className)}
        aria-label={open ? "Close search" : "Search the website"}
        aria-expanded={open}
        aria-controls={panelId}
      >
        {open ? <X className="size-6" strokeWidth={2} aria-hidden /> : <Search className="size-6" strokeWidth={2} aria-hidden />}
      </button>
      {open && (
        <div id={panelId} className="absolute inset-x-0 top-full z-40 border-t border-[#e3edf2] bg-white px-4 py-3 shadow-md md:px-8">
          <SearchCombobox autoFocus onDone={() => setOpen(false)} />
        </div>
      )}
    </>
  );
}
