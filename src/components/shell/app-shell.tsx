"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Eye, LoaderCircle, LogOut, Menu, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { ReportProblemDialog } from "@/components/actions/report-problem";
import { RoutineCheckDialog } from "@/components/actions/routine-check";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { Sheet } from "@/components/ui/sheet";
import { ROLE_LABEL, useSession, type Membership, type OrgMembership, type Role } from "@/lib/auth/session";
import { AdminScopeContext, PERSPECTIVE_LABEL, resolvePerspective, useAdminScope, type AdminCategory } from "@/lib/auth/admin-scope";
import { getSupabase } from "@/lib/supabase/client";
import { SiteDataProvider, useSiteData } from "@/lib/data/site-data";
import { WORKSPACE_LABEL, WorkspacePreviewContext, isOrgWorkspace, useWorkspacePreview, type PreviewCustomer, type Workspace } from "@/lib/auth/workspace-preview";
import { firstName } from "@/lib/greeting";
import { cn } from "@/lib/cn";
import { LegalChrome } from "@/components/legal/legal-chrome";
import { isLegalPath } from "@/lib/legal/content";
import { EnvironmentDialog } from "./environment-dialog";
import { FARMER_NAV, isActive, NAV_GROUPS, visibleModule } from "@/lib/nav/modules";
import { ShellContext, type ShellActions } from "./shell-context";
import { useToast } from "@/components/ui/toast";

import { SiteMenu } from "./site-menu";

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");
}

/**
 * The administrator sidebar (owner's mockup, 16 Dec 2026): grouped modules from one registry. Collapsed (laptop) shows icons only, each with its name as a tooltip.
 */
function SidebarNav({ category, role, customer = false, collapsed = false, dense = false, onNavigate }: { category: AdminCategory | null; role?: Role | null; customer?: boolean; collapsed?: boolean; dense?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const item = (active: boolean) =>
    cn(
      "flex items-center gap-3 rounded-xl text-[15px] transition-colors",
      // Laptop (pointer): 40 px rows so every module fits on a 900 px screen; the phone menu keeps 44 px targets.
      dense ? "min-h-10" : "min-h-11",
      collapsed ? "justify-center px-0" : "px-3",
      active ? "bg-info-soft font-semibold text-ink" : "text-ink-muted hover:bg-surface-muted hover:text-ink",
    );
  if (!category && (role === "farmer" || (customer && !role))) {
    return (
      <nav className="flex flex-col pt-2" aria-label="Main">
        <ul className="flex flex-col gap-0.5">
          {FARMER_NAV.map((f, i) => {
            const active = i === 0 && pathname === "/dashboard";
            return (
              <li key={f.href}>
                <Link href={f.href} onClick={onNavigate} aria-current={active ? "page" : undefined} title={collapsed ? f.label : undefined}
                  aria-label={collapsed ? f.label : undefined} className={item(active)}>
                  <f.icon className={cn("size-[18px] shrink-0", active ? "text-accent" : "text-ink-subtle")} aria-hidden />
                  {!collapsed && <span className="flex-1">{f.label}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    );
  }
  return (
    <nav className="flex flex-col" aria-label="Main">
      {NAV_GROUPS.map((group) => {
        const modules = group.modules.filter((m) => visibleModule(m, { category, role, customer }));
        if (!modules.length) return null;
        return (
          <div key={group.label} className={dense ? "pt-3 first:pt-2" : "pt-4 first:pt-2"}>
            {collapsed ? (
              <div className="mx-3 mb-2 border-t border-line" aria-hidden />
            ) : (
              <p className="px-3 pb-1.5 text-xs font-semibold text-ink-subtle">{group.label}</p>
            )}
            <ul className="flex flex-col gap-0.5">
              {modules.map((m) => {
                const active = isActive(m.href, pathname);
                const Icon = m.icon;
                return (
                  <li key={m.slug}>
                    <Link href={m.href} onClick={onNavigate} aria-current={active ? "page" : undefined} title={collapsed ? m.label : undefined}
                      aria-label={collapsed ? m.label : undefined} className={item(active)}>
                      <Icon className={cn("size-[18px] shrink-0", active ? "text-accent" : "text-ink-subtle")} aria-hidden />
                      {!collapsed && <span className="flex-1">{m.label}</span>}
                      {!collapsed && m.collapsible && (active
                        ? <ChevronDown className="size-4 text-ink-subtle" aria-hidden />
                        : <ChevronRight className="size-4 text-ink-subtle" aria-hidden />)}
                    </Link>
                    {(!m.collapsible || active) && m.children?.map((c) => {
                      // A tab whose route is the module's own (Inbox at /communications) is active only on that exact route.
                      const childActive = c.href === "/legal" ? isLegalPath(pathname) : c.href === m.href ? pathname === c.href : isActive(c.href, pathname);
                      const ChildIcon = c.icon;
                      return (
                        <Link key={c.href} href={c.href} onClick={onNavigate} aria-current={childActive ? "page" : undefined}
                          title={collapsed ? c.label : undefined} aria-label={collapsed ? c.label : undefined}
                          className={cn(item(childActive), "mt-0.5 text-sm", !collapsed && "pl-9")}>
                          <ChildIcon className={cn("size-4 shrink-0", childActive ? "text-accent" : "text-ink-subtle")} aria-hidden />
                          {!collapsed && <span className="flex-1">{c.label}</span>}
                        </Link>
                      );
                    })}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

function SignOutButton({ onSignOut, collapsed = false }: { onSignOut: () => void; collapsed?: boolean }) {
  return (
    <button
      type="button"
      onClick={onSignOut}
      title={collapsed ? "Sign out" : undefined}
      aria-label={collapsed ? "Sign out" : undefined}
      className={cn(
        "flex min-h-11 w-full items-center gap-3 rounded-xl text-[15px] text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink",
        collapsed ? "justify-center" : "px-3",
      )}
    >
      <LogOut className="size-[18px] text-ink-subtle" aria-hidden />
      {!collapsed && "Sign out"}
    </button>
  );
}

const COLLAPSED_KEY = "as-sidebar-collapsed";
function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

/** Responsive app frame. Laptop: floating sidebar card (collapsible) + top bar card. Phone: compact header + menu. */
function Waiting({ unconfigured = false }: { unconfigured?: boolean }) {
  return (
    <div className="grid min-h-dvh place-items-center p-6 text-ink-muted">
      {unconfigured ? <p>The app is not connected to its database yet.</p> : <LoaderCircle className="size-6 animate-spin" aria-label="Loading" />}
    </div>
  );
}

/**
 * Not signed in (or still checking). Trust & legal pages are public: visitors read them in the public layout.
 * Every other app route sends visitors to sign in.
 */
function SignedOutGate({ status, reason, children }: { status: "loading" | "signed_out" | "unconfigured"; reason?: "inactive"; children: React.ReactNode }) {
  const router = useRouter();
  const publicPage = isLegalPath(usePathname());
  useEffect(() => {
    // `?ended=1` tells the server to show sign-in even if it still holds a session this browser could not use.
    // `ended=inactive` also tells the person why: their account is no longer active.
    if (status === "signed_out" && !publicPage) router.replace(`/sign-in?ended=${reason === "inactive" ? "inactive" : "1"}`);
  }, [status, reason, router, publicPage]);
  if (publicPage && status !== "loading") return <LegalChrome>{children}</LegalChrome>;
  return <Waiting unconfigured={status === "unconfigured"} />;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const session = useSession();
  const router = useRouter();

  if (session.status !== "signed_in") {
    return (
      <Suspense fallback={<Waiting />}>
        <SignedOutGate status={session.status} reason={session.status === "signed_out" ? session.reason : undefined}>
          {children}
        </SignedOutGate>
      </Suspense>
    );
  }

  return (
    <SignedIn
      name={session.profile?.fullName ?? session.user.email ?? "User"}
      memberships={session.memberships}
      organisations={session.organisations}
      platformAdmin={!!session.profile?.isPlatformAdmin}
      customer={!!session.customer}
      userId={session.user.id}
      onSignOut={async () => { await session.signOut(); router.replace("/sign-in"); }}
    >
      {children}
    </SignedIn>
  );
}

/**
 * Unified administration (17 Dec 2026): one shell for every administrator category. It holds View as (Super
 * administrator, read-only, audited) and the water system in focus, and gives every screen the resolved scope.
 */
function SignedIn({
  name, memberships, organisations, platformAdmin, customer, userId, onSignOut, children,
}: {
  name: string;
  memberships: Membership[];
  organisations: OrgMembership[];
  platformAdmin: boolean;
  /** A farmer's or household's own account: their dashboard only. */
  customer: boolean;
  userId: string;
  onSignOut: () => void;
  children: React.ReactNode;
}) {
  const [previewState, setPreviewState] = useState<Workspace | null>(null);
  const [viewAs, setViewAs] = useState<OrgMembership | null>(null);
  const [viewCustomer, setViewCustomer] = useState<PreviewCustomer | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const preview = platformAdmin ? previewState : null;
  const setPreview = useCallback((w: Workspace | null, org: OrgMembership | null = null, customerChoice: PreviewCustomer | null = null) => {
    setPreviewState(w);
    setViewAs(isOrgWorkspace(w) ? org : null);
    setViewCustomer(w === "customer" ? customerChoice : null);
    setFocused(null);
  }, []);
  const previewValue = useMemo(
    () => ({ preview, previewOrg: preview ? viewAs : null, previewCustomer: preview === "customer" ? viewCustomer : null, setPreview }),
    [preview, viewAs, viewCustomer, setPreview],
  );
  const resolved = resolvePerspective({ platformAdmin, organisations, viewAs: preview ? viewAs : null, focusedSite: focused });
  const scope = useMemo(
    () => ({ ...resolved, siteId: focused ?? memberships[0]?.siteId ?? null, focusSite: setFocused }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resolved is derived from the listed values
    [resolved.perspective, resolved.category, resolved.org?.id, resolved.readOnly, focused, memberships],
  );
  // The membership for the water system in view (null when an organisation administrator looks at a system they
  // oversee but do not work on: reading is allowed by the database, site actions are not).
  const membership = memberships.find((m) => m.siteId === scope.siteId);
  return (
    <WorkspacePreviewContext.Provider value={previewValue}>
      <AdminScopeContext.Provider value={scope}>
        <SiteDataProvider siteId={scope.siteId ?? undefined}>
          <Frame name={name} membership={membership} platformAdmin={platformAdmin} customer={customer && !membership && !scope.category}
            userId={userId} onSignOut={onSignOut}>
            {children}
          </Frame>
        </SiteDataProvider>
      </AdminScopeContext.Provider>
    </WorkspacePreviewContext.Provider>
  );
}

function Frame({
  name,
  membership,
  platformAdmin,
  customer,
  userId,
  onSignOut,
  children,
}: {
  name: string;
  membership: Membership | undefined;
  platformAdmin: boolean;
  customer: boolean;
  userId: string;
  onSignOut: () => void;
  children: React.ReactNode;
}) {
  const { data, reload } = useSiteData();
  const [panel, setPanel] = useState<"report" | "routine" | "environment" | null>(null);
  const { preview, previewOrg, previewCustomer, setPreview } = useWorkspacePreview();
  const scope = useAdminScope();
  const { notify } = useToast();
  async function exitPreview() {
    // Ending a View as of an organisation is audited, like its start.
    if (previewOrg) {
      const { data: ok, error } = await getSupabase()!.rpc("admin_view_as", { p_org: null });
      if (error || ok !== "ok") return notify("error", "Could not exit the preview. Check your connection and try again.");
    }
    setPreview(null);
  }
  const actions = useMemo<ShellActions>(
    () => ({
      openReport: () => setPanel("report"),
      openRoutine: () => setPanel("routine"),
    }),
    [],
  );
  const siteName = data?.site.name ?? membership?.siteName ?? "";
  const role = membership?.role;
  const scopeLabel = scope.category === "super" ? "Platform (all organisations)" : (scope.org?.name ?? null);
  const categoryLabel = scope.category ? PERSPECTIVE_LABEL[scope.category] : null;
  // In View as the sidebar is the viewed category's own, without the Super administrator's site roles.
  const navRole = scope.readOnly ? null : role;
  const canControl = role === "committee" || role === "admin";
  const [menuOpen, setMenuOpen] = useState(false);
  // Laptop sidebar width, remembered in this browser only (a convenience; nothing breaks without storage).
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const toggleCollapsed = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSED_KEY, c ? "0" : "1");
      } catch {
        /* storage blocked: the choice lasts for this visit */
      }
      return !c;
    });

  return (
    <ShellContext.Provider value={actions}>
      <div className={cn("min-h-dvh md:grid", collapsed ? "md:grid-cols-[5.5rem_minmax(0,1fr)]" : "md:grid-cols-[17.5rem_minmax(0,1fr)]")}>
        {/* Laptop sidebar: a floating card, collapsible to icons */}
        <aside className="hidden md:block md:p-3 md:pr-0">
          <div className="sticky top-3 flex h-[calc(100dvh-1.5rem)] flex-col overflow-y-auto rounded-3xl border border-line bg-surface px-3 pb-4 pt-3 shadow-card">
            <div className={cn("flex items-center gap-1", collapsed && "flex-col")}>
              <Link href="/dashboard" className={cn("block rounded-2xl bg-surface-soft py-3", collapsed ? "px-2" : "flex-1 px-4")} aria-label="AquaSentinel home">
                {collapsed ? <Logo variant="mark" height={32} /> : <Logo height={30} />}
              </Link>
              <button type="button" onClick={toggleCollapsed} aria-expanded={!collapsed} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                className="grid size-11 shrink-0 place-items-center rounded-full text-ink-subtle hover:bg-surface-muted hover:text-ink">
                {collapsed ? <PanelLeftOpen className="size-5" aria-hidden /> : <PanelLeftClose className="size-5" aria-hidden />}
              </button>
            </div>
            <SidebarNav category={scope.category} role={navRole} customer={customer} collapsed={collapsed} dense />
            {/* Sign out sits at the bottom of the sidebar and returns to the sign-in page. */}
            <div className="mt-auto border-t border-line pt-3">
              <SignOutButton onSignOut={onSignOut} collapsed={collapsed} />
            </div>
          </div>
        </aside>

        <div className="flex min-w-0 flex-col">
          {/* Top bar: a floating card on laptop, a compact header on phone */}
          <div className="sticky top-0 z-30 md:px-3 md:pt-3">
            <header className="flex h-16 items-center gap-3 border-b border-line bg-surface/95 px-4 backdrop-blur md:h-[4.25rem] md:rounded-3xl md:border md:px-5 md:shadow-card">
              <button type="button" onClick={() => setMenuOpen(true)} aria-label="Open menu" aria-expanded={menuOpen}
                className="-ml-2 grid size-11 place-items-center rounded-full text-ink hover:bg-surface-muted md:hidden">
                <Menu className="size-6" aria-hidden />
              </button>
              <Link href="/dashboard" className="md:hidden" aria-label="AquaSentinel home">
                <Logo height={28} />
              </Link>
              {(scopeLabel || siteName) && (
                <SiteMenu
                  name={preview === "customer" ? `Farmer: ${previewCustomer?.name ?? "demonstration farm"}`
                    : scope.perspective === "site" ? siteName || "Water system" : (scopeLabel ?? siteName)}
                  viewAs={platformAdmin}
                  scopeLabel={scopeLabel}
                  orgId={scope.org?.id ?? null}
                  platform={scope.category === "super"}
                  fallbackSites={membership ? [{ id: membership.siteId, name: membership.siteName }] : []}
                  focused={scopeLabel ? (scope.perspective === "site" ? scope.siteId : null) : null}
                  onFocus={(id) => scope.focusSite(id)}
                />
              )}
              <div className="ml-auto flex items-center gap-2 whitespace-nowrap md:gap-3">
                <span className="hidden text-sm text-ink-muted xl:inline">
                  Welcome <b className="font-semibold text-ink">{firstName(name) || name}</b>
                </span>
                {(categoryLabel || role || customer) && !preview && (
                  <span className="hidden rounded-full bg-info-soft px-3 py-1.5 text-xs font-semibold text-accent lg:inline">
                    {categoryLabel ?? (role ? ROLE_LABEL[role] : "Customer")}
                  </span>
                )}
                <NotificationBell userId={userId} />
                <button onClick={() => setPanel("environment")} className="grid size-11 place-items-center rounded-full" aria-label="Account and environment">
                  <span className="grid size-10 place-items-center rounded-full bg-surface-muted text-sm font-bold text-ink-muted">{initials(name)}</span>
                </button>
              </div>
            </header>
          </div>

          {preview && (
            <div className="mx-4 mt-3 flex items-center gap-3 rounded-2xl border border-info/30 bg-info-soft px-4 py-2 md:mx-3" role="status">
              <Eye className="size-4 shrink-0 text-accent" aria-hidden />
              <p className="min-w-0 flex-1 text-sm text-ink">
                Previewing <b className="font-semibold">{WORKSPACE_LABEL[preview]}</b>
                {previewOrg && <> · {previewOrg.name}</>}
                {previewCustomer && <> · {previewCustomer.name}</>}
                <span className="hidden text-ink-muted sm:inline"> · your role and data are unchanged, actions are off</span>
              </p>
              <button
                type="button"
                onClick={() => void exitPreview()}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-accent hover:underline"
              >
                <X className="size-4" aria-hidden /> Exit preview
              </button>
            </div>
          )}

          <main className="relative mx-auto w-full max-w-[88rem] flex-1 px-4 pb-12 pt-6 md:px-8 md:pt-8">{children}</main>

        </div>
      </div>

      {/* Phone: the same navigation behind the menu button */}
      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title="Menu" side="left">
        <div className="flex min-h-full flex-col">
          <SidebarNav category={scope.category} role={navRole} customer={customer} onNavigate={() => setMenuOpen(false)} />
          <div className="mt-6 border-t border-line pt-3">
            <SignOutButton onSignOut={onSignOut} />
          </div>
        </div>
      </Sheet>
      {membership && (
        <>
          <ReportProblemDialog open={panel === "report"} onClose={() => setPanel(null)} siteId={membership.siteId} />
          <RoutineCheckDialog open={panel === "routine"} onClose={() => setPanel(null)} siteId={membership.siteId} onDone={reload} />
        </>
      )}
      <EnvironmentDialog
        open={panel === "environment"}
        onClose={() => setPanel(null)}
        siteId={membership?.siteId}
        canControl={canControl && !preview}
        account={{ name, role: categoryLabel ?? (membership ? ROLE_LABEL[membership.role] : customer ? "Customer" : "No water system yet") }}
        admin={platformAdmin}
        onSignOut={onSignOut}
        onDone={() => {
          reload();
          setPanel(null);
        }}
      />
    </ShellContext.Provider>
  );
}
