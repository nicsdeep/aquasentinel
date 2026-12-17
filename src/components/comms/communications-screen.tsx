"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { ConfirmIdentity } from "@/components/auth/confirm-identity";
import { useAdminScope } from "@/lib/auth/admin-scope";
import { useSession } from "@/lib/auth/session";
import { COMMUNICATIONS_TABS } from "@/lib/nav/modules";
import { cn } from "@/lib/cn";
import { InboxTab } from "./inbox-tab";
import { SentTab } from "./sent-tab";
import { AnnouncementsTab } from "./announcements-tab";
import { DeliveryTab } from "./delivery-tab";
import { TemplatesTab } from "./templates-tab";

export type CommsTab = "inbox" | "sent" | "announcements" | "delivery" | "templates";

export interface TabProps {
  siteId: string;
  siteName: string;
  platformAdmin: boolean;
  /** Runs a change; if the database answers "reauth_required", asks for a fresh code and runs it again. */
  withReauth: (retry: () => void) => void;
}

/**
 * Communications (owner's mockup, 17 Dec 2026): one module, five tabs. Managers of the site (administrator,
 * owner/operator, water committee) only; everyone else has their own messages in the bell.
 */
export function CommunicationsScreen({ tab }: { tab: CommsTab }) {
  const session = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const [retry, setRetry] = useState<(() => void) | null>(null);
  const scope = useAdminScope();
  // The water system in focus (scope chip), else the person's first one.
  const membership = session.status === "signed_in"
    ? (session.memberships.find((m) => m.siteId === scope.siteId) ?? session.memberships[0])
    : undefined;
  const platformAdmin = session.status === "signed_in" && !!session.profile?.isPlatformAdmin;
  const allowed = platformAdmin || (!!membership && ["admin", "operator", "committee"].includes(membership.role));
  useEffect(() => {
    if (session.status === "signed_in" && !allowed) router.replace("/dashboard");
  }, [session.status, allowed, router]);
  if (!allowed || !membership) return null;

  const props: TabProps = {
    siteId: membership.siteId,
    siteName: membership.siteName,
    platformAdmin,
    withReauth: (again) => setRetry(() => again),
  };

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <ConfirmIdentity
        open={retry !== null}
        onClose={() => setRetry(null)}
        onConfirmed={() => {
          const again = retry;
          setRetry(null);
          again?.();
        }}
      />
      <div className="flex items-center gap-3">
        <span className="hidden size-12 shrink-0 place-items-center rounded-2xl bg-info-soft text-accent sm:grid" aria-hidden>
          <MessageCircle className="size-6" />
        </span>
        <div>
          <h1 className="font-serif text-[clamp(30px,3.4vw,44px)] leading-[1.05] tracking-[-0.02em] text-ink">Communications</h1>
          <p className="mt-1 text-sm text-ink-muted">Messages, alerts and replies for the {membership.siteName}, by SMS and in the app.</p>
        </div>
      </div>

      <nav aria-label="Communications" className="flex gap-2 overflow-x-auto border-b border-line pb-px">
        {COMMUNICATIONS_TABS.map((t) => {
          const active = pathname === t.href;
          const Icon = t.icon;
          return (
            <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined}
              className={cn("-mb-px flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-medium",
                active ? "border-accent text-accent" : "border-transparent text-ink-muted hover:text-ink")}>
              <Icon className="size-4" aria-hidden /> {t.label}
            </Link>
          );
        })}
      </nav>

      {tab === "inbox" && <InboxTab {...props} />}
      {tab === "sent" && <SentTab {...props} />}
      {tab === "announcements" && <AnnouncementsTab {...props} />}
      {tab === "delivery" && <DeliveryTab {...props} />}
      {tab === "templates" && <TemplatesTab {...props} />}
    </div>
  );
}
