/** Shared wording and formatting for Customers, Smart meters and Billing & payments (pure, unit-tested). */

export type CustomerKind = "household" | "farm" | "water_point" | "institution";
export type UsageStatus = "normal" | "higher" | "no_data";
export type BillStatus = "issued" | "part_paid" | "paid";
export type PaymentMethod = "mpesa_simulated" | "cash";
export type PaymentStatus = "pending" | "confirmed" | "failed";

export const CUSTOMER_KINDS: Record<CustomerKind, string> = {
  household: "Household",
  farm: "Farm",
  water_point: "Water point",
  institution: "Institution",
};

export const USAGE_STATUS: Record<UsageStatus, { label: string; tone: "ok" | "warn" | "off" }> = {
  normal: { label: "Normal", tone: "ok" },
  higher: { label: "Higher than usual", tone: "warn" },
  no_data: { label: "No recent reading", tone: "off" },
};

export const BILL_STATUS: Record<BillStatus, { label: string; tone: "ok" | "warn" | "info" }> = {
  issued: { label: "Unpaid", tone: "info" },
  part_paid: { label: "Part paid", tone: "warn" },
  paid: { label: "Paid", tone: "ok" },
};

/** The simulated provider is always named as such: a simulated payment is never presented as real settlement. */
export const METHOD: Record<PaymentMethod, string> = {
  mpesa_simulated: "M-Pesa (simulated)",
  cash: "Cash",
};

export const PAYMENT_STATUS: Record<PaymentStatus, { label: string; tone: "ok" | "warn" | "crit" }> = {
  pending: { label: "Waiting for confirmation", tone: "warn" },
  confirmed: { label: "Confirmed", tone: "ok" },
  failed: { label: "Failed", tone: "crit" },
};

/** "KSh 1,250" (whole shillings unless there are cents). */
export function kes(amount: number | null | undefined): string {
  const n = Number(amount ?? 0);
  return `KSh ${n.toLocaleString("en-KE", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** "12.4 m³" with one decimal (three below 1 m³ so small household use is not shown as 0.0). */
export function m3(value: number | null | undefined): string {
  if (value == null) return "–";
  const n = Number(value);
  return `${n.toLocaleString("en-KE", { maximumFractionDigits: Math.abs(n) < 1 ? 3 : 1, minimumFractionDigits: Math.abs(n) < 1 ? 2 : 1 })} m³`;
}

/** "+254 7•• ••• 123": the list never shows a full number (owner decision 16 Dec 2026). */
export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return "No number";
  return `${phone.slice(0, 5)}•• ••• ${phone.slice(-3)}`;
}

/** Share of the billed amount collected, rounded; null when nothing was billed. */
export function collectionRate(billed: number, collected: number): number | null {
  return billed > 0 ? Math.round((collected / billed) * 100) : null;
}

/** Month name for a bill period: "Nov 2026". */
export function month(isoDate: string): string {
  return new Date(`${isoDate.slice(0, 10)}T12:00:00`).toLocaleDateString("en-KE", { month: "short", year: "numeric" });
}

/** The first day of last month (YYYY-MM-DD), the default billing period. */
export function lastMonth(now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1, 12);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

/** Daily use from cumulative readings: the difference between the last reading of each day and the day before. */
export function dailyUse(readings: { reading_m3: number; read_at: string }[], days: number, now = new Date()): { day: string; m3: number | null }[] {
  const sorted = [...readings].sort((a, b) => a.read_at.localeCompare(b.read_at));
  const endOfDay = (offset: number) => {
    const d = new Date(now);
    d.setHours(24, 0, 0, 0);
    d.setDate(d.getDate() - offset);
    return d.getTime();
  };
  const at = (t: number) => {
    let v: number | null = null;
    for (const r of sorted) { if (new Date(r.read_at).getTime() <= t) v = Number(r.reading_m3); else break; }
    return v;
  };
  const out: { day: string; m3: number | null }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const end = at(Math.min(endOfDay(i), now.getTime()));
    const start = at(endOfDay(i + 1));
    const label = new Date(endOfDay(i) - 1).toLocaleDateString("en-KE", { day: "numeric", month: "short" });
    out.push({ day: label, m3: end == null || start == null ? null : Math.round((end - start) * 1000) / 1000 });
  }
  return out;
}

/** `billing_summary(p_sites)`: providers only (null for county oversight and people without access). */
export interface BillingSummary {
  customers: number;
  customers_new_month: number;
  meters: number;
  today_m3: number;
  higher: number;
  by_zone: { zone: string; m3: number }[];
  last_month: { month: string; billed: number; collected: number; bills: number } | null;
  outstanding: number;
  collected_month: number;
  recent_readings: { serial: string; customer: string | null; latest_m3: number | null; today_m3: number; usage_status: UsageStatus }[];
}
