import { BILL_STATUS, kes, m3, METHOD, month, type BillStatus, type PaymentMethod, type UsageStatus } from "@/lib/billing/format";
import { A4, fit, SimplePdf, wrap } from "@/lib/pdf/simple-pdf";

/** What `farmer_dashboard` returns: one read for the farmer's dashboard and their PDF report. */
export interface FarmerHomeData {
  farmer?: { name: string | null; is_farmer_member: boolean };
  customer: { id: string; name: string; account_no: string; kind: string; zone: string; has_account: boolean; is_simulated: boolean } | null;
  site?: { id: string; name: string; location: string | null; timezone: string; status: "normal" | "warning" | "needs_attention" | "offline";
    last_reading_at: string | null; is_simulated: boolean; auto_pump_control: boolean; latitude?: number | null; longitude?: number | null } | null;
  latest?: Partial<Record<"tank_level" | "pump_running" | "flow_rate" | "outlet_flow" | "solar_power" | "pressure", { value: number; at: string }>>;
  today?: { pumped_m3: number };
  trend?: { at: string; value: number }[];
  leak?: { reference: string; title: string; detected_at: string } | null;
  maintenance?: { title: string; due_on: string } | null;
  waiting?: boolean;
  can_control?: boolean;
  meter?: { serial: string; latest_m3: number | null; latest_at: string | null; today_m3: number; avg_daily_m3: number; usage_status: UsageStatus } | null;
  usage?: { day: string; m3: number }[];
  bill?: { number: string; period_start: string; usage_m3: number; amount_kes: number; paid_kes: number; status: BillStatus; due_on: string } | null;
  payments?: { amount_kes: number; method: PaymentMethod; receipt_no: string | null; confirmed_at: string }[];
  pump_events?: PumpEvent[];
  service_events?: { reference: string; title: string; detected_at: string; recovered_at: string | null; closed_at: string | null; status: string }[];
  messages?: { title: string; at: string; channels: string[] }[] | null;
  period?: { days: number; from: string; to: string };
}

export interface PumpEvent {
  action: "stop_pump" | "start_pump";
  origin: "automatic" | "protective" | "manual";
  reason: string;
  requested_at: string;
  confirmed_at: string;
  simulated: boolean;
}

/** Automatic pump control thresholds (database: _tank_guard). */
export const TANK_FULL = 95;
export const TANK_RESTART = 40;

/** One line for a pump event, in plain words. */
export function pumpEventTitle(e: PumpEvent): string {
  const what = e.action === "stop_pump" ? "Pump stopped" : "Pump restarted";
  if (e.origin === "automatic") return e.action === "stop_pump" ? "Tank full: pump stopped automatically" : "Tank refilling: pump restarted automatically";
  if (e.origin === "protective") return `${what} to protect against a suspected leak`;
  return `${what} at the water team's request`;
}

/** "Confirmed by the simulated local controller" on demonstration sites; never claims a real switch it did not see. */
export const controllerWord = (e: PumpEvent) => (e.simulated ? "Simulated local controller" : "Local controller");

export function usageTotal(usage: { m3: number }[] | undefined) {
  return (usage ?? []).reduce((a, u) => a + Number(u.m3 || 0), 0);
}

const time = (iso: string | null | undefined, tz: string) =>
  iso ? new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso)) : "-";
const day = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

const INK: [number, number, number] = [12, 26, 58];
const MUTED: [number, number, number] = [62, 79, 105];
const NAVY: [number, number, number] = [0, 58, 114];
const BAND: [number, number, number] = [245, 251, 250];

/**
 * The farmer's water report as a PDF: who and where, a summary, pump and tank events (each a recorded controller
 * confirmation), service interruptions, daily water use, the latest bill and payments, and an honesty note on
 * demonstration sites. Built only from `farmer_home` data; nothing is invented.
 */
export function farmerReportPdf(d: FarmerHomeData, now = new Date()): Uint8Array {
  const pdf = new SimplePdf();
  const tz = d.site?.timezone ?? "Africa/Nairobi";
  const L = 48;
  const R = A4.width - 48;
  const W = R - L;
  let y = 0;

  const header = (first: boolean) => {
    pdf.rect(0, 0, A4.width, first ? 118 : 52, NAVY);
    pdf.text(L, 32, "AquaSentinel", { size: 16, bold: true, color: [255, 255, 255] });
    pdf.text(R, 32, "Water report", { size: 12, color: [255, 255, 255], align: "right" });
    if (first && d.site) {
      const who = d.customer ? `${d.customer.name} · ${d.customer.account_no} · ${d.customer.zone}` : `${d.farmer?.name ?? "Farmer"} · Farmer`;
      pdf.text(L, 62, fit(who, 12, W, true), { size: 12, bold: true, color: [255, 255, 255] });
      pdf.text(L, 80, fit(`${d.site?.name ?? ""}${d.site?.location ? `, ${d.site.location}` : ""}`, 10, W), { size: 10, color: [226, 243, 249] });
      const period = d.period ? `${day(d.period.from)} to ${day(d.period.to)} (${d.period.days} days)` : "";
      pdf.text(L, 98, `Period: ${period} · Generated ${time(now.toISOString(), tz)}`, { size: 9, color: [226, 243, 249] });
    }
    y = first ? 146 : 80;
  };
  const ensure = (h: number) => {
    if (y + h > A4.height - 60) {
      pdf.addPage();
      header(false);
    }
  };
  const heading = (title: string) => {
    ensure(40);
    y += 8;
    pdf.text(L, y, title, { size: 12, bold: true, color: NAVY });
    y += 8;
    pdf.line(L, y, R, y, [0, 175, 206], 1);
    y += 16;
  };
  const table = (cols: { title: string; width: number; align?: "right" }[], rows: string[][], empty: string) => {
    const head = () => {
      pdf.rect(L, y - 11, W, 16, BAND);
      let x = L + 4;
      for (const c of cols) {
        pdf.text(c.align === "right" ? x + c.width - 8 : x, y, c.title, { size: 8.5, bold: true, color: MUTED, align: c.align });
        x += c.width;
      }
      y += 16;
    };
    if (rows.length === 0) {
      ensure(18);
      pdf.text(L, y, empty, { size: 9.5, color: MUTED });
      y += 18;
      return;
    }
    ensure(34);
    head();
    for (const r of rows) {
      if (y + 16 > A4.height - 60) {
        pdf.addPage();
        header(false);
        head();
      }
      let x = L + 4;
      cols.forEach((c, i) => {
        pdf.text(c.align === "right" ? x + c.width - 8 : x, y, fit(r[i] ?? "", 9, c.width - 10), { size: 9, color: INK, align: c.align });
        x += c.width;
      });
      pdf.line(L, y + 5, R, y + 5);
      y += 16;
    }
    y += 6;
  };

  header(true);
  if (!d.site) {
    pdf.text(L, y, "No water system was found for this account.", { size: 11 });
    return pdf.bytes();
  }

  // Summary
  heading("Summary");
  const used = usageTotal(d.usage);
  const days = d.usage?.length || 1;
  const pumps = d.pump_events ?? [];
  const autoStops = pumps.filter((e) => e.origin === "automatic" && e.action === "stop_pump").length;
  const service = d.service_events ?? [];
  const balance = d.bill ? Number(d.bill.amount_kes) - Number(d.bill.paid_kes) : 0;
  const summary: [string, string][] = [
    ["Water used in the period", d.meter ? `${m3(used)} (about ${m3(used / days)} a day)` : "No meter linked"],
    ["Water pumped today (water system)", d.today ? m3(d.today.pumped_m3) : "No reading"],
    ["Tank now", d.latest?.tank_level ? `${Math.round(d.latest.tank_level.value)}%` : "No reading"],
    ["Pump now", d.latest?.pump_running ? (d.latest.pump_running.value === 1 ? "Running" : "Stopped") : "No reading"],
    ["Automatic pump control", d.site.auto_pump_control ? `On: stops at ${TANK_FULL}% full, restarts at ${TANK_RESTART}%` : "Off on this water system"],
    ["Automatic stops (tank full)", String(autoStops)],
    ["Service interruptions", String(service.length)],
    ["Latest bill", d.bill ? `${d.bill.number} · ${month(d.bill.period_start)} · ${kes(d.bill.amount_kes)} · ${BILL_STATUS[d.bill.status].label}${balance > 0 ? ` · balance ${kes(balance)}` : ""}` : "No bill yet"],
  ];
  for (const [k, v] of summary) {
    ensure(16);
    pdf.text(L, y, k, { size: 9.5, color: MUTED });
    pdf.text(L + 190, y, fit(v, 9.5, W - 190), { size: 9.5, bold: true });
    y += 16;
  }
  y += 4;

  heading("Pump and tank events");
  table(
    [{ title: "When", width: 78 }, { title: "What happened", width: 165 }, { title: "Why", width: 130 }, { title: "Confirmed by", width: W - 373 }],
    pumps.map((e) => [time(e.confirmed_at, tz), pumpEventTitle(e), e.reason, controllerWord(e)]),
    "No pump stops or starts in this period.",
  );

  heading("Service interruptions");
  table(
    [{ title: "Reference", width: 70 }, { title: "Problem", width: 190 }, { title: "Reported", width: 90 }, { title: "Water restored", width: 90 }, { title: "Status", width: W - 440 }],
    service.map((s) => [s.reference, s.title, time(s.detected_at, tz), time(s.recovered_at, tz), s.closed_at ? "Resolved" : s.recovered_at ? "Restored" : "Open"]),
    "No service interruptions in this period.",
  );

  heading("Daily water use");
  const usage = [...(d.usage ?? [])].reverse();
  const half = Math.ceil(usage.length / 2);
  const pairs = usage.slice(0, half).map((u, i) => [day(u.day), m3(u.m3), usage[half + i] ? day(usage[half + i].day) : "", usage[half + i] ? m3(usage[half + i].m3) : ""]);
  table([{ title: "Day", width: W / 4 }, { title: "Used", width: W / 4, align: "right" }, { title: "Day", width: W / 4 }, { title: "Used", width: W / 4, align: "right" }],
    pairs, "No meter readings in this period.");

  heading("Payments");
  table(
    [{ title: "Date", width: 110 }, { title: "Receipt", width: 130 }, { title: "Method", width: 150 }, { title: "Amount", width: W - 390, align: "right" }],
    (d.payments ?? []).map((p) => [time(p.confirmed_at, tz), p.receipt_no ?? "-", METHOD[p.method], kes(p.amount_kes)]),
    "No payments in this period.",
  );

  // Honesty note (demonstration water system) and footer.
  const notes = [
    "Each pump stop or start is counted only when the local controller confirmed it. AquaSentinel asks; the controller acts.",
    ...(d.site.is_simulated ? ["This water system is a demonstration: its sensor readings, pump controller, meter readings and M-Pesa payments are simulated."] : []),
  ];
  ensure(20 + notes.length * 26);
  y += 6;
  for (const note of notes) for (const line of wrap(note, 8.5, W)) {
    pdf.text(L, y, line, { size: 8.5, color: MUTED });
    y += 12;
  }
  return pdf.bytes();
}

/** File name for the download: aquasentinel-report-NGM-0009-2026-12-17.pdf */
export function reportFileName(d: FarmerHomeData, now = new Date()) {
  return `aquasentinel-report-${(d.customer?.account_no ?? d.farmer?.name ?? "farmer").replace(/\s+/g, "-").replace(/[^A-Za-z0-9-]/g, "")}-${now.toISOString().slice(0, 10)}.pdf`;
}
