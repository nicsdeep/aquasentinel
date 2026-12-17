"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, ImageOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { formatSiteTime } from "@/lib/format";
import { resultMessage, type IncidentPhoto } from "@/lib/incidents";
import { getSupabase } from "@/lib/supabase/client";

const BUCKET = "incident-evidence";
const TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 8 * 1024 * 1024;
const field = "mt-1 block w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-base";

/** Short-lived links to the private photos (the bucket is never public). */
function useSignedUrls(photos: IncidentPhoto[]) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const key = photos.map((p) => p.path).join("|");
  useEffect(() => {
    if (!key) return;
    let live = true;
    getSupabase()!.storage.from(BUCKET).createSignedUrls(key.split("|"), 3600).then(({ data }) => {
      if (!live || !data) return;
      setUrls(Object.fromEntries(data.filter((d) => d.signedUrl).map((d) => [d.path ?? "", d.signedUrl as string])));
    });
    return () => { live = false; };
  }, [key]);
  return urls;
}

/** Photos taken by the team, stored privately for this water system's members and its administrators. */
export function EvidencePanel({ photos, timezone }: { photos: IncidentPhoto[]; timezone: string }) {
  const urls = useSignedUrls(photos);
  if (!photos.length) return <p className="text-sm text-ink-muted">No photos yet. The team adds them from the site.</p>;
  return (
    <ul className="grid grid-cols-2 gap-2">
      {photos.slice(-4).map((p) => (
        <li key={p.id} className="relative aspect-[4/3] overflow-hidden rounded-xl bg-surface-muted">
          {urls[p.path] ? (
            <a href={urls[p.path]} target="_blank" rel="noreferrer" className="block size-full">
              {/* eslint-disable-next-line @next/next/no-img-element -- signed, private, short-lived URL */}
              <img src={urls[p.path]} alt={p.caption ?? "Incident photo"} className="size-full object-cover" />
            </a>
          ) : (
            <span className="grid size-full place-items-center text-ink-subtle"><ImageOff className="size-5" aria-hidden /></span>
          )}
          <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2 pb-1.5 pt-6 text-[11px] leading-tight text-white">
            <span className="block truncate font-semibold">{p.caption ?? "Photo"}</span>
            {formatSiteTime(p.created_at, timezone)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Add a photo: upload to the private bucket under <site>/<incident>/, then record it (the database checks both). */
export function AddEvidence({ incidentId, siteId, disabled, onDone }: { incidentId: string; siteId: string; disabled: boolean; onDone: () => void }) {
  const { notify } = useToast();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function save() {
    if (!file) return setError("Choose a photo.");
    if (!TYPES.includes(file.type)) return setError("Use a JPEG, PNG or WebP photo.");
    if (file.size > MAX_BYTES) return setError("The photo is larger than 8 MB.");
    setBusy(true);
    setError(null);
    const db = getSupabase()!;
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = `${siteId}/${incidentId}/${crypto.randomUUID()}.${ext}`;
    const up = await db.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) {
      setBusy(false);
      return setError("The photo could not be uploaded. Check your connection and try again.");
    }
    const { data, error: e } = await db.rpc("incident_evidence_add", { p_incident: incidentId, p_path: path, p_caption: caption });
    setBusy(false);
    if (e || data !== "ok") return setError(e ? "Could not reach the server. Try again." : resultMessage(String(data)));
    notify("success", "Photo added to the incident.");
    setOpen(false);
    setFile(null);
    setCaption("");
    onDone();
  }

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)} disabled={disabled}>
        <Camera className="size-4" aria-hidden /> Add evidence
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Add evidence" description="A photo from the site: the leak, the damage or the repair. Only this water system's team and its administrators can see it.">
        <div className="space-y-3">
          <label className="block text-sm font-medium">
            Photo (JPEG, PNG or WebP, up to 8 MB)
            <input ref={input} type="file" accept={TYPES.join(",")} capture="environment" className={field}
              onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(null); }} />
          </label>
          <label className="block text-sm font-medium">
            Caption (optional)
            <input className={field} maxLength={120} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="e.g. Leak location near the river crossing" />
          </label>
          {error && <p role="alert" className="text-sm font-medium text-crit">{error}</p>}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={() => void save()}>Upload photo</Button>
        </div>
      </Dialog>
    </>
  );
}
