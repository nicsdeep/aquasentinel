"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpDown, ChevronLeft, ChevronRight, CircleMinus, Ellipsis, Lock, LockOpen, Pencil, Search, Send, ShieldCheck, Trash2, UserPlus, Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { ConfirmIdentity } from "@/components/auth/confirm-identity";
import { UserDrawer, type DrawerResult } from "./user-drawer";
import { ROLE_LABEL, useSession, type Role } from "@/lib/auth/session";
import {
  actionsFor, addedMessage, callUsersApi, countByStatus, initials, invitationMessage, invitationWent, messageFor, queryUsers, roleText, USER_STATUS, userStatus,
  type SortKey, type StatusFilter, type UserAction, type UserQuery, type UserRow,
} from "@/lib/admin/users";
import { formatAge, secondsSince } from "@/lib/format";
import { getSupabase } from "@/lib/supabase/client";
import { cn } from "@/lib/cn";

const ROLES: Role[] = ["operator", "technician", "committee", "admin", "farmer"];
const FILTERS: StatusFilter[] = ["all", "active", "pending", "suspended", "inactive", "no_access", "deleted"];
const field = "min-h-11 rounded-xl border border-line bg-surface px-3 text-sm";

const ACTION_META: Record<UserAction, { label: string; icon: typeof Pencil; danger?: boolean }> = {
  edit: { label: "View and edit", icon: Pencil },
  invite: { label: "Resend invitation", icon: Send },
  suspend: { label: "Suspend account", icon: Lock },
  inactive: { label: "Make inactive", icon: CircleMinus },
  reactivate: { label: "Reactivate account", icon: LockOpen },
  delete: { label: "Delete user", icon: Trash2, danger: true },
  assign: { label: "Add to site", icon: UserPlus },
};

type Assign = { user: UserRow; role: Role; busy: boolean };
type Confirm = { action: "suspend" | "inactive" | "delete"; user: UserRow; footprint?: { incidents: number; sms: number; activity: number } | null };

/** Ellipsis menu for one user: secondary actions, with the reason shown when one is unavailable. */
function RowMenu({ user, items, busy, onPick }: { user: UserRow; items: ReturnType<typeof actionsFor>; busy: boolean; onPick: (a: UserAction) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  if (!items.length) return <span className="block size-11" />;
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        disabled={busy}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Actions for ${user.full_name}`}
        className="grid size-11 place-items-center rounded-full text-ink-muted hover:bg-surface-muted disabled:opacity-60"
      >
        {busy ? <span className="size-4 animate-spin rounded-full border-2 border-line border-t-accent" aria-label="Working" /> : <Ellipsis className="size-5" aria-hidden />}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-20 mt-1 w-64 rounded-xl border border-line bg-surface p-1 shadow-card">
          {items.map(({ action, disabled }) => {
            const meta = ACTION_META[action];
            return (
              <button
                key={action}
                role="menuitem"
                type="button"
                disabled={!!disabled}
                title={disabled}
                onClick={() => {
                  setOpen(false);
                  onPick(action);
                }}
                className={cn(
                  "flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50",
                  meta.danger ? "text-crit" : "text-ink",
                )}
              >
                <meta.icon className="size-4 shrink-0" aria-hidden />
                <span className="flex-1">
                  {meta.label}
                  {disabled && <span className="block text-xs text-ink-subtle">{disabled}</span>}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function StatusPill({ user }: { user: UserRow }) {
  const meta = USER_STATUS[userStatus(user)];
  return (
    <Badge tone={meta.tone}>
      <meta.icon className="size-3.5" aria-hidden /> {meta.label}
    </Badge>
  );
}

/**
 * Users (owner's mockup, 16 Dec 2026): add, invite, edit, change role, suspend, make inactive, reactivate and safely
 * delete users, with search, filters, sorting and pages. Platform administrators only. The database is the single
 * source of truth: every action is confirmed by the server, then the list reloads from the database; Realtime keeps it
 * in step with changes made anywhere else.
 */
export function UsersConsole({ siteId, siteName }: { siteId: string; siteName: string }) {
  const session = useSession();
  const { notify } = useToast();
  const myId = session.status === "signed_in" ? session.user.id : null;
  const [rows, setRows] = useState<UserRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [query, setQuery] = useState<UserQuery>({ search: "", role: "all", status: "all", sort: "name", descending: false, page: 1 });
  const [drawer, setDrawer] = useState<{ open: boolean; editing: UserRow | null }>({ open: false, editing: null });
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  /** A change refused for want of a recent sign-in code; retried once the administrator confirms. */
  const [retry, setRetry] = useState<(() => void) | null>(null);
  const [assign, setAssign] = useState<Assign | null>(null);
  const reconciled = useRef(false);

  const load = useCallback(async () => {
    const { data, error } = await getSupabase()!.rpc("admin_list_users", { p_site: siteId });
    if (error) return setFailed(true);
    setFailed(false);
    setRows((data ?? []) as UserRow[]);
    // Once per visit: bring the Supabase Auth mirrors (display name, ban) in line with AquaSentinel's records.
    if (!reconciled.current) {
      reconciled.current = true;
      const drift = await getSupabase()!.rpc("admin_identity_drift");
      const repairable = ((drift.data ?? []) as Array<{ kind: string }>).some((d) => d.kind === "name_mismatch" || d.kind === "ban_mismatch");
      if (repairable) {
        const res = await callUsersApi("/api/admin/people/reconcile", "POST");
        if (res.result !== "ok") notify("error", "Some accounts could not be brought in line with Supabase Auth. Open Users again to retry.");
      }
    }
  }, [siteId, notify]);

  // Live: memberships, profiles (status, name) and this site's audit entries refresh the list in place.
  useEffect(() => {
    const db = getSupabase()!;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 150);
    };
    const first = setTimeout(load, 0);
    const channel = db
      .channel(`users-${siteId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "site_members", filter: `site_id=eq.${siteId}` }, soon)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "profiles" }, soon)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "audit_log", filter: `site_id=eq.${siteId}` }, soon)
      .subscribe();
    return () => {
      clearTimeout(first);
      clearTimeout(timer);
      db.removeChannel(channel);
    };
  }, [siteId, load]);

  const counts = useMemo(() => countByStatus(rows ?? []), [rows]);
  const view = useMemo(() => queryUsers(rows ?? [], query), [rows, query]);
  const set = (patch: Partial<UserQuery>) => setQuery((q) => ({ ...q, page: 1, ...patch }));
  const sortBy = (sort: SortKey) => setQuery((q) => ({ ...q, sort, descending: q.sort === sort ? !q.descending : sort === "last_sign_in" }));

  /** Runs one server action: loading, no double submit, confirmed result, reload from the database. */
  async function run(user: UserRow, path: string, method: "POST" | "DELETE", body: unknown, success: (r: Awaited<ReturnType<typeof callUsersApi>>) => string) {
    if (busy) return;
    setBusy(user.user_id);
    const res = await callUsersApi(path, method, body);
    setBusy(null);
    if (res.result === "reauth_required") return setRetry(() => () => void run(user, path, method, body, success));
    await load();
    if (res.result === "ok") return notify("success", success(res));
    notify("error", res.invitation ? invitationMessage(res.invitation) : messageFor(res.result));
  }

  async function pick(user: UserRow, action: UserAction) {
    if (action === "edit") return setDrawer({ open: true, editing: user });
    if (action === "assign") return setAssign({ user, role: "technician", busy: false });
    if (action === "invite")
      return run(user, `/api/admin/people/${user.user_id}/invite`, "POST", undefined, (r) => invitationMessage(r.invitation ?? { sent: true }));
    if (action === "reactivate")
      return run(user, `/api/admin/people/${user.user_id}/status`, "POST", { status: "active" }, () => `${user.full_name} is active again and can sign in.`);
    if (action === "delete") {
      setConfirm({ action, user, footprint: undefined });
      const { data } = await getSupabase()!.rpc("admin_user_footprint", { p_user: user.user_id });
      setConfirm((c) => (c?.user.user_id === user.user_id ? { ...c, footprint: (data as Confirm["footprint"]) ?? null } : c));
      return;
    }
    setConfirm({ action, user });
  }

  async function confirmed() {
    if (!confirm) return;
    const { action, user } = confirm;
    setConfirm(null);
    if (action === "delete")
      return run(user, `/api/admin/people/${user.user_id}`, "DELETE", undefined, () => `${user.full_name} was deleted. Their history is kept.`);
    return run(user, `/api/admin/people/${user.user_id}/status`, "POST", { status: action === "suspend" ? "suspended" : "inactive" }, () =>
      action === "suspend" ? `${user.full_name} is suspended and signed out.` : `${user.full_name} is inactive and signed out.`,
    );
  }

  async function addToSite() {
    if (!assign || assign.busy) return;
    const { user, role } = assign;
    setAssign({ ...assign, busy: true });
    const { data, error } = await getSupabase()!.rpc("admin_add_member", { p_site: siteId, p_user: user.user_id, p_role: role });
    if (data === "reauth_required") {
      setAssign({ ...assign, busy: false });
      return setRetry(() => () => void addToSite());
    }
    setAssign(null);
    await load();
    if (!error && data === "ok") return notify("success", `${user.full_name} is now ${ROLE_LABEL[role]} on ${siteName}.`);
    notify("error", messageFor(error ? "failed" : String(data)));
  }

  function drawerDone(r: DrawerResult) {
    setDrawer({ open: false, editing: null });
    void load();
    if (r.kind === "saved") {
      if (myId && drawer.editing?.user_id === myId) void session.refresh();
      return notify("success", r.unchanged ? "Nothing to change." : `Saved. ${r.name}'s details are updated.`);
    }
    notify(!r.invitation || invitationWent(r.invitation) ? "success" : "error", addedMessage(r.name, r.invitation));
  }

  const confirmCopy = confirm && {
    suspend: {
      title: `Suspend ${confirm.user.full_name}?`,
      text: "They are signed out at once and cannot sign in until you reactivate the account. Their records are kept.",
      button: "Suspend account",
    },
    inactive: {
      title: `Make ${confirm.user.full_name} inactive?`,
      text: "For someone who has left. They are signed out at once and cannot sign in. You can reactivate them later.",
      button: "Make inactive",
    },
    delete: {
      title: `Delete ${confirm.user.full_name}?`,
      text: "Their name and number are removed and they can never sign in again. This cannot be undone.",
      button: "Delete user",
    },
  }[confirm.action];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <ConfirmIdentity
        open={retry !== null}
        onClose={() => setRetry(null)}
        onConfirmed={() => {
          const again = retry;
          setRetry(null);
          again?.();
        }}
      />
      <UserDrawer
        open={drawer.open}
        editing={drawer.editing}
        siteId={siteId}
        onClose={() => setDrawer({ open: false, editing: null })}
        onReauth={(again) => setRetry(() => again)}
        onDone={drawerDone}
      />
      <Dialog open={!!confirm} onClose={() => setConfirm(null)} title={confirmCopy?.title ?? ""} description={confirmCopy?.text}>
        {confirm?.action === "delete" && (
          <p className="mb-4 rounded-xl bg-surface-muted px-3 py-2 text-sm text-ink" aria-live="polite">
            {confirm.footprint === undefined
              ? "Checking their records…"
              : confirm.footprint
                ? `Kept and still linked (as "Deleted user"): ${confirm.footprint.incidents} incidents, ${confirm.footprint.sms} SMS, ${confirm.footprint.activity} activity records.`
                : "Their records could not be checked. They are kept either way."}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button>
          <Button variant="danger" onClick={() => void confirmed()} disabled={confirm?.action === "delete" && confirm.footprint === undefined}>
            {confirmCopy?.button}
          </Button>
        </div>
      </Dialog>

      <Dialog open={!!assign} onClose={() => setAssign(null)} title={`Add ${assign?.user.full_name ?? ""} to ${siteName}`}
        description="This account exists in Supabase Auth but is on no site, so it can't see anything yet. Choose a role.">
        <label htmlFor="assign-role" className="text-sm font-semibold text-ink">Role</label>
        <select id="assign-role" className={cn(field, "mt-1.5 w-full")} value={assign?.role ?? "technician"}
          onChange={(e) => assign && setAssign({ ...assign, role: e.target.value as Role })}>
          {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </select>
        <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => setAssign(null)}>Cancel</Button>
          <Button variant="dark" loading={assign?.busy} onClick={() => void addToSite()}>Add to site</Button>
        </div>
      </Dialog>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="hidden size-12 shrink-0 place-items-center rounded-2xl bg-info-soft text-accent sm:grid" aria-hidden>
            <Users className="size-6" />
          </span>
          <div>
            <h1 className="font-serif text-[clamp(30px,3.4vw,44px)] leading-[1.05] tracking-[-0.02em] text-ink">Users</h1>
            <p className="mt-1 text-sm text-ink-muted">Manage user accounts, roles and access to the {siteName}.</p>
          </div>
        </div>
        <Button variant="primary" onClick={() => setDrawer({ open: true, editing: null })}>
          <UserPlus className="size-4" aria-hidden /> Add user
        </Button>
      </div>

      <div role="group" aria-label="Filter by status" className="flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={query.status === f}
            onClick={() => set({ status: f })}
            className={cn(
              "flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium",
              query.status === f ? "border-accent bg-info-soft text-accent" : "border-line bg-surface text-ink-muted hover:text-ink",
            )}
          >
            {f === "all" ? "All users" : USER_STATUS[f].label}
            <span className="tabular-nums font-semibold">{counts[f]}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <label className="relative flex-1">
          <span className="sr-only">Search users</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" aria-hidden />
          <input
            type="search"
            className={cn(field, "w-full pl-9")}
            placeholder="Search by name, email or phone"
            value={query.search}
            onChange={(e) => set({ search: e.target.value })}
          />
        </label>
        <label className="sm:w-52">
          <span className="sr-only">Role</span>
          <select className={cn(field, "w-full")} value={query.role} onChange={(e) => set({ role: e.target.value as Role | "all" })}>
            <option value="all">All roles</option>
            {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
        </label>
      </div>

      {failed && <p className="rounded-xl bg-crit-soft p-4 font-medium text-crit" role="alert">The list could not be loaded. Check your connection and try again.</p>}
      {!rows && !failed && <div className="h-64 animate-pulse rounded-2xl bg-surface-muted" aria-label="Loading users" />}

      {rows && (
        <div className="rounded-2xl border border-line bg-surface">
          <div className="hidden grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1.1fr)_minmax(0,1.3fr)_minmax(0,1.1fr)_44px] items-center gap-3 border-b border-line px-4 py-3 text-xs font-semibold uppercase tracking-wider text-ink-subtle md:grid">
            <button type="button" onClick={() => sortBy("name")} className="flex items-center gap-1 text-left uppercase" aria-label="Sort by name">
              Name <ArrowUpDown className="size-3.5" aria-hidden />
            </button>
            <span>Contact</span>
            <span>Role</span>
            <span>Status</span>
            <button type="button" onClick={() => sortBy("last_sign_in")} className="flex items-center gap-1 text-left uppercase" aria-label="Sort by last sign in">
              Last sign in <ArrowUpDown className="size-3.5" aria-hidden />
            </button>
            <span className="sr-only">Actions</span>
          </div>

          {view.rows.length === 0 && (
            <p className="px-4 py-10 text-center text-sm text-ink-muted">
              {rows.length ? "No users match these filters." : "No users yet. Add the first one."}
            </p>
          )}

          <ul className="divide-y divide-line">
            {view.rows.map((u) => (
              <li
                key={u.user_id}
                className="grid grid-cols-[minmax(0,1fr)_44px] items-center gap-x-3 gap-y-1 px-4 py-3 md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1.1fr)_minmax(0,1.3fr)_minmax(0,1.1fr)_44px]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-info-soft text-xs font-bold text-accent" aria-hidden>
                    {initials(u.full_name)}
                  </span>
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 truncate font-semibold text-ink">
                      <span className="truncate">{u.full_name}</span>
                      {u.is_platform_admin && <ShieldCheck className="size-4 shrink-0 text-accent" aria-label="Platform administrator" />}
                      {u.user_id === myId && <span className="shrink-0 text-xs font-normal text-ink-subtle">(you)</span>}
                    </p>
                    <p className="truncate text-xs text-ink-muted md:hidden">
                      {roleText(u, ROLE_LABEL)} · {u.phone_masked ?? "No number"}
                    </p>
                  </div>
                </div>
                <div className="row-start-1 col-start-2 md:col-start-auto md:row-start-auto md:order-last">
                  <RowMenu user={u} items={actionsFor(u, rows, myId)} busy={busy === u.user_id} onPick={(a) => void pick(u, a)} />
                </div>
                <div className="hidden min-w-0 text-sm md:block">
                  <p className="truncate text-ink">{u.email ?? "No email"}</p>
                  <p className="truncate text-ink-muted">{u.phone_masked ?? "No number"}</p>
                </div>
                <p className="hidden text-sm text-ink md:block">{roleText(u, ROLE_LABEL)}</p>
                <div className="col-span-2 flex flex-wrap items-center gap-2 pl-12 md:col-span-1 md:pl-0">
                  <StatusPill user={u} />
                  <span className="text-xs text-ink-subtle md:hidden">
                    {u.last_sign_in_at ? `Signed in ${formatAge(secondsSince(u.last_sign_in_at))}` : "Never signed in"}
                  </span>
                </div>
                <p className="hidden text-sm text-ink-muted md:block">{u.last_sign_in_at ? formatAge(secondsSince(u.last_sign_in_at)) : "Never"}</p>
              </li>
            ))}
          </ul>

          <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2 text-sm text-ink-muted">
            <p aria-live="polite">{view.total ? `Showing ${view.from}–${view.to} of ${view.total} users` : "0 users"}</p>
            <div className="flex items-center gap-1">
              <button type="button" disabled={view.page <= 1} onClick={() => setQuery((q) => ({ ...q, page: view.page - 1 }))}
                className="grid size-11 place-items-center rounded-full hover:bg-surface-muted disabled:opacity-40" aria-label="Previous page">
                <ChevronLeft className="size-5" aria-hidden />
              </button>
              <span className="tabular-nums">{view.page} / {view.pages}</span>
              <button type="button" disabled={view.page >= view.pages} onClick={() => setQuery((q) => ({ ...q, page: view.page + 1 }))}
                className="grid size-11 place-items-center rounded-full hover:bg-surface-muted disabled:opacity-40" aria-label="Next page">
                <ChevronRight className="size-5" aria-hidden />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
