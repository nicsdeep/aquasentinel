"use client";

import { Droplets, MessageSquareText, ReceiptText, Smartphone } from "lucide-react";
import { communityMessage } from "@/lib/auth/workspace-preview";
import type { SiteData } from "@/lib/data/site-data";
import { formatAge, secondsSince } from "@/lib/format";
import { statusPhrase } from "@/lib/greeting";
import { TONE_CLASSES } from "@/lib/status";
import { cn } from "@/lib/cn";

/**
 * Previews for the two workspaces that have no signed-in role yet (Switch Workspace, platform administrator only).
 * They show only the simulated demonstration site's status, which the administrator can already read. No customer
 * records exist, so none are shown or invented.
 */

function StatusCard({ data, now }: { data: SiteData; now: number }) {
  const p = statusPhrase(data.site.status);
  return (
    <section className="flex items-start gap-4 rounded-3xl border border-line bg-surface p-5 shadow-card md:p-6">
      <span className={cn("grid size-12 shrink-0 place-items-center rounded-2xl", TONE_CLASSES[p.tone])}>
        <Droplets className="size-6" aria-hidden />
      </span>
      <div>
        <h2 className="text-lg font-semibold text-ink">{p.text}</h2>
        <p className="text-sm text-ink-muted">
          {data.site.name} · Updated {formatAge(secondsSince(data.site.last_reading_at, now))}
        </p>
      </div>
    </section>
  );
}

export function CustomerPreview({ data, now }: { data: SiteData; now: number }) {
  const msg = communityMessage(data.site.status, data.site.name);
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="font-serif text-[clamp(38px,5vw,64px)] leading-[1.02] tracking-[-0.02em] text-ink">Your water</h1>
        <p className="mt-3 text-[15px] text-ink-muted">What a registered household or farm sees after signing in.</p>
      </div>
      <StatusCard data={data} now={now} />
      <section className="rounded-3xl border border-line bg-surface p-5 shadow-card md:p-6">
        <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
          <MessageSquareText className="size-5 text-ink-subtle" aria-hidden /> Service notice
        </h2>
        <p className="mt-2 text-[15px] text-ink">{msg.en}</p>
      </section>
      <section className="rounded-3xl border border-dashed border-line bg-surface-muted p-5 md:p-6">
        <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
          <ReceiptText className="size-5 text-ink-subtle" aria-hidden /> Meter readings and bills
        </h2>
        <p className="mt-2 text-sm text-ink-muted">These appear here once smart metering and billing are connected. No customer accounts exist yet.</p>
      </section>
    </div>
  );
}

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
