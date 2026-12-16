import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import { moduleBySlug, type AppModule } from "@/lib/nav/modules";

/** The one Coming soon page for unfinished modules (owner-authorised, 16 Dec 2026): no data, no metrics, no actions. */
export function ComingSoon({ module }: { module: AppModule }) {
  const Icon = module.icon;
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <h1 className="font-serif text-[clamp(30px,3.4vw,44px)] leading-[1.05] tracking-[-0.02em] text-ink">{module.label}</h1>
      <section className="grid place-items-center rounded-2xl border border-line bg-surface px-6 py-12 text-center">
        <span className="grid size-14 place-items-center rounded-2xl bg-info-soft text-accent" aria-hidden>
          <Icon className="size-7" />
        </span>
        <h2 className="mt-4 text-lg font-semibold text-ink">Coming soon</h2>
        <p className="mt-2 max-w-lg text-sm text-ink-muted">{module.description}</p>
        {module.children?.map((c) => (
          <Link key={c.href} href={c.href} className="mt-4 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent hover:underline">
            {c.label} <ChevronRight className="size-4" aria-hidden />
          </Link>
        ))}
      </section>
    </div>
  );
}

/** Each unfinished module's route file is two lines: its title and this page (owner-authorised, 16 Dec 2026). */
export function comingSoonMetadata(slug: string): Metadata {
  return { title: moduleBySlug(slug)?.label };
}

export function ComingSoonPage({ slug }: { slug: string }) {
  const m = moduleBySlug(slug);
  if (!m || m.status !== "soon") throw new Error(`Unknown module ${slug}`);
  return <ComingSoon module={m} />;
}
