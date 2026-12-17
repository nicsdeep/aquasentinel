"use client";

import { MessageSquareText, Smartphone } from "lucide-react";
import { communityMessage } from "@/lib/auth/workspace-preview";
import type { SiteData } from "@/lib/data/site-data";

/**
 * Preview of the General community workspace (View as, platform administrator only): the water status as it reaches
 * people without an account, by SMS and on the noticeboard. Read-only; nothing is invented. (Farmers and customers
 * with an account have their own dashboard: components/farmer/farmer-home.tsx.)
 */

export function CommunityPreview({ data }: { data: SiteData }) {
  const msg = communityMessage(data.site.status, data.site.name);
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="font-serif text-[clamp(38px,5vw,64px)] leading-[1.02] tracking-[-0.02em] text-ink">Community access</h1>
        <p className="mt-3 text-[15px] text-ink-muted">
          No account or smartphone needed: water status reaches everyone by SMS on any phone and on the community noticeboard.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-3xl border border-line bg-surface p-5 shadow-card md:p-6">
          <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
            <Smartphone className="size-5 text-ink-subtle" aria-hidden /> SMS on a basic phone
          </h2>
          <div className="mt-4 space-y-2">
            {[msg.en, msg.sw].map((text) => (
              <p key={text} className="max-w-[18rem] rounded-2xl rounded-bl-md bg-surface-muted px-4 py-3 text-sm text-ink">{text}</p>
            ))}
          </div>
        </section>
        <section className="rounded-3xl border border-line bg-surface p-5 shadow-card md:p-6">
          <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
            <MessageSquareText className="size-5 text-ink-subtle" aria-hidden /> Community noticeboard
          </h2>
          <div className="mt-4 rounded-2xl border border-line p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">Water notice · Tangazo la maji</p>
            <p className="mt-2 text-[15px] font-medium text-ink">{msg.en}</p>
            <p className="mt-1 text-[15px] text-ink-muted">{msg.sw}</p>
          </div>
        </section>
      </div>
    </div>
  );
}
