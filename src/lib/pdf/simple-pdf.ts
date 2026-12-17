/**
 * A small PDF writer for AquaSentinel reports (A4, the standard Helvetica fonts, text, lines and filled boxes).
 * Written here instead of adding a PDF library: reports need only text and tables. Text is encoded as WinAnsi, so
 * English and Kiswahili (and "m³") print correctly. Pure and unit-tested; returns the file's bytes.
 */
export const A4 = { width: 595.28, height: 841.89 };

type Rgb = [number, number, number];
interface TextOpts {
  size?: number;
  bold?: boolean;
  color?: Rgb;
  align?: "left" | "right";
}

const HELVETICA_WIDTHS: Record<string, number> = {
  " ": 278, "!": 278, '"': 355, "#": 556, $: 556, "%": 889, "&": 667, "'": 191, "(": 333, ")": 333, "*": 389, "+": 584,
  ",": 278, "-": 333, ".": 278, "/": 278, ":": 278, ";": 278, "<": 584, "=": 584, ">": 584, "?": 556, "@": 1015,
  "[": 278, "\\": 278, "]": 278, "^": 469, _: 556, "`": 333, "{": 334, "|": 260, "}": 334, "~": 584, "³": 333, "·": 278,
  "–": 556, "—": 1000, "’": 222, "“": 333, "”": 333, "•": 350, "≈": 584,
};
const UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const UPPER_W = [667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611];
const LOWER_W = [556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500];

/** Approximate width of `text` in points (Helvetica metrics; bold is about 5% wider). */
export function textWidth(text: string, size: number, bold = false) {
  let units = 0;
  for (const ch of text) {
    if (ch >= "0" && ch <= "9") units += 556;
    else if (UPPER.includes(ch)) units += UPPER_W[UPPER.indexOf(ch)];
    else if (ch >= "a" && ch <= "z") units += LOWER_W[ch.charCodeAt(0) - 97];
    else units += HELVETICA_WIDTHS[ch] ?? 556;
  }
  return (units / 1000) * size * (bold ? 1.05 : 1);
}

/** Shortens `text` with "…" ("...") so it fits `max` points. */
export function fit(text: string, size: number, max: number, bold = false) {
  if (textWidth(text, size, bold) <= max) return text;
  let t = text;
  while (t.length > 1 && textWidth(`${t}...`, size, bold) > max) t = t.slice(0, -1);
  return `${t.trimEnd()}...`;
}

/** Splits `text` into lines no wider than `max` points. */
export function wrap(text: string, size: number, max: number, bold = false): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && textWidth(next, size, bold) > max) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

const WIN_ANSI: Record<string, number> = { "€": 0x80, "‚": 0x82, "…": 0x85, "–": 0x96, "—": 0x97, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95 };

function encode(text: string) {
  let out = "";
  for (const ch of text.replace(/≈/g, "~")) {
    const code = WIN_ANSI[ch] ?? ch.charCodeAt(0);
    const c = code > 255 ? 63 : code; // "?" for characters outside WinAnsi
    if (c === 40 || c === 41 || c === 92) out += `\\${String.fromCharCode(c)}`;
    else if (c < 32 || c > 126) out += `\\${c.toString(8).padStart(3, "0")}`;
    else out += String.fromCharCode(c);
  }
  return out;
}

const n = (v: number) => (Math.round(v * 100) / 100).toString();
const rgb = (c: Rgb) => c.map((v) => n(v / 255)).join(" ");

export class SimplePdf {
  private pages: string[][] = [];
  private ops: string[] = [];

  constructor() {
    this.addPage();
  }

  addPage() {
    this.ops = [];
    this.pages.push(this.ops);
  }

  get pageCount() {
    return this.pages.length;
  }

  /** Text at (x, y) from the top-left corner of the page, in points. */
  text(x: number, y: number, text: string, o: TextOpts = {}) {
    const size = o.size ?? 10;
    const left = o.align === "right" ? x - textWidth(text, size, o.bold) : x;
    this.ops.push(`BT /${o.bold ? "F2" : "F1"} ${n(size)} Tf ${rgb(o.color ?? [12, 26, 58])} rg ${n(left)} ${n(A4.height - y)} Td (${encode(text)}) Tj ET`);
  }

  line(x1: number, y1: number, x2: number, y2: number, color: Rgb = [220, 232, 230], width = 0.75) {
    this.ops.push(`${rgb(color)} RG ${n(width)} w ${n(x1)} ${n(A4.height - y1)} m ${n(x2)} ${n(A4.height - y2)} l S`);
  }

  rect(x: number, y: number, w: number, h: number, fill: Rgb) {
    this.ops.push(`${rgb(fill)} rg ${n(x)} ${n(A4.height - y - h)} ${n(w)} ${n(h)} re f`);
  }

  /** The finished file. */
  bytes(): Uint8Array {
    const objects: string[] = [];
    const add = (body: string) => objects.push(body) ;
    add("<< /Type /Catalog /Pages 2 0 R >>");
    add(""); // pages, filled in below
    add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const kids: number[] = [];
    for (const ops of this.pages) {
      const stream = ops.join("\n");
      add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
      const contentId = objects.length;
      add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.width} ${A4.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`);
      kids.push(objects.length);
    }
    objects[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;

    let out = "%PDF-1.4\n";
    const offsets: number[] = [];
    objects.forEach((body, i) => {
      offsets.push(out.length);
      out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xref = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (const o of offsets) out += `${o.toString().padStart(10, "0")} 00000 n \n`;
    out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    // Every character is one byte (WinAnsi codes are escaped to ASCII above), so offsets are byte offsets.
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
    return bytes;
  }
}
