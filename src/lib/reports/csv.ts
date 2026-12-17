/** CSV export for reports and the audit log: RFC 4180 quoting; formula-like cells are neutralised for spreadsheets. */
export function toCsv(head: string[], rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** Save a CSV in the browser (a UTF-8 byte-order mark so spreadsheet programs read Kiswahili and "³" correctly). */
export function downloadCsv(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Non-revenue water: the share of supplied water that was not metered at customers; null when it cannot be computed. */
export function nonRevenueWater(suppliedM3: number, consumedM3: number): number | null {
  if (!(suppliedM3 > 0) || consumedM3 < 0 || consumedM3 > suppliedM3) return null;
  return Math.round(((suppliedM3 - consumedM3) / suppliedM3) * 100);
}
