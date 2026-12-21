import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { money, type PricedQuote } from "./quote-pricing";
import { BUSINESS, QUOTE_ABOUT } from "./quote-terms";
import { QUOTE_LOGO_PNG_BASE64 } from "./quote-logo";

// Owner quote PDF (stage 1, 30 Nov 2026; restyled 8 Dec 2026 to match Blain's manual quote template,
// "HSU Rental/MW/Quotes/31 Grandview Ave.docx"). Built from an issued quote's frozen snapshot only.
// Shows lines ex GST, rebates, GST once and the inc-GST total. Never the draughtproofing
// breakdown (labour, materials, margin), supplier cost or margin.

export type QuoteSnapshot = {
  number: number;
  version: number;
  ref: string; // e.g. HSU-20261222-KOET-HC-B v2
  /** A, B… when the quote is one of a job's options (22 Dec 2026). */
  optionLetter?: string | null;
  issuedAt: string; // ISO
  issuedOn: string; // formatted, Melbourne
  validUntil: string; // YYYY-MM-DD
  validUntilText: string; // formatted
  property: { address: string; agency: string | null };
  owner: { name: string | null; email: string | null } | null;
  priced: PricedQuote;
  termsVersion: string;
  termsReviewed: boolean;
  /** Approved for sending before legal review (who, when). Absent on quotes issued before 9 Dec 2026. */
  termsApproved?: string | null;
  terms: { n: number; title: string; body: string }[];
  veuNote: string | null;
  settingsId: number;
};

const UNIT_WORDS = new Set(["UNIT", "APT", "APARTMENT", "FLAT", "SHOP", "SUITE", "LEVEL", "LOT", "VILLA", "TOWNHOUSE"]);

/** First four letters of the street name: "1/4 Rowland Street, Kew" -> "ROWL", "20A Rosslyn St" -> "ROSS". */
export function streetCode(address: string): string {
  // "Unit 3, 12 Smith St": the first comma part has no street name, so look at the next one.
  for (const part of address.split(",")) {
    const word = part.toUpperCase().split(/[\s/]+/).find((w) => /^[A-Z']{2,}$/.test(w) && !UNIT_WORDS.has(w));
    if (word) return word.replace(/'/g, "").slice(0, 4);
  }
  return "PROP";
}

/**
 * Blain's quote number style (8 Dec 2026): HSU-<date of the first version, Melbourne>-<street code>,
 * e.g. HSU-20261208-ROWL, then "HSU-20261208-ROWL v2" for a revised version. Display only: the
 * database keys quotes on number + version.
 */
export function quoteRef(address: string, firstIssuedAt: string, version: number, jobCode?: string | null): string {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Melbourne", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(firstIssuedAt)).replace(/-/g, "");
  return `HSU-${ymd}-${streetCode(address)}${jobCode ? `-${jobCode}` : ""}${version > 1 ? ` v${version}` : ""}`;
}

/** Short code for a job quoted separately, so its number differs from the property's other quote. */
export function jobCode(activity: string | null): string {
  const a = (activity ?? "").toLowerCase();
  if (a.startsWith("heating") || a.startsWith("cooling")) return "HC";
  if (a.startsWith("insul")) return "INS";
  if (a.startsWith("draught")) return "DP";
  if (a.startsWith("shower")) return "SH";
  return (activity ?? "JOB").replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() || "JOB";
}

const hex = (h: string) => rgb(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255);
const GREEN = hex("1B5E20");
const PALE = hex("E8F5E9");
const GOLD = hex("D4A017");
const INK = hex("222222");
const GREY = hex("666666");
const LINE = hex("BDBDBD");
const WHITE = rgb(1, 1, 1);
const RED = rgb(0.7, 0.1, 0.1);
const A4: [number, number] = [595.28, 841.89];
const M = 40;
const RIGHT = A4[0] - M;
const WIDTH = RIGHT - M;
const PRICE_COL = 150; // width of the price column in the scope table
const PAD = 6;

function clean(s: string): string {
  return s
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/…/g, "...")
    .replace(/[^\n\x20-\x7E\xA0-\xFF]/g, "");
}

/** "16/11/26" style, Melbourne date of an instant. */
function shortDate(iso: string): string {
  return new Intl.DateTimeFormat("en-AU", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "Australia/Melbourne" }).format(new Date(iso));
}

type Style = { size?: number; f?: PDFFont; color?: RGB };

export async function buildQuotePdf(q: QuoteSnapshot): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Quote ${q.ref} - ${clean(q.property.address)}`);
  doc.setProducer("HomeStar Evidence Portal");
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const logo = await doc.embedPng(Buffer.from(QUOTE_LOGO_PNG_BASE64, "base64"));

  let page: PDFPage = doc.addPage(A4);
  let y = A4[1] - M;
  const newPage = () => { page = doc.addPage(A4); y = A4[1] - M; };
  const need = (h: number) => { if (y - h < M + 24) newPage(); };

  const wrap = (text: string, f: PDFFont, size: number, w: number): string[] => {
    const lines: string[] = [];
    for (const p of clean(text).split("\n")) {
      let line = "";
      for (const word of p.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (f.widthOfTextAtSize(next, size) > w && line) { lines.push(line); line = word; } else line = next;
      }
      lines.push(line);
    }
    return lines;
  };
  const lh = (size: number) => size * 1.3;
  const draw = (t: string, x: number, yy: number, o: Style = {}) =>
    page.drawText(clean(t), { x, y: yy, size: o.size ?? 10, font: o.f ?? font, color: o.color ?? INK });
  const drawRight = (t: string, xr: number, yy: number, o: Style = {}) =>
    draw(t, xr - (o.f ?? font).widthOfTextAtSize(clean(t), o.size ?? 10), yy, o);
  const para = (t: string, o: Style & { gap?: number } = {}) => {
    const size = o.size ?? 10;
    for (const line of wrap(t, o.f ?? font, size, WIDTH)) {
      need(lh(size));
      draw(line, M, y - size, o);
      y -= lh(size);
    }
    y -= o.gap ?? 6;
  };
  const heading = (t: string) => { need(48); y -= 4; draw(t, M, y - 13, { size: 13, f: bold, color: GREEN }); y -= 21; };
  const box = (x: number, top: number, w: number, h: number, fill?: RGB) =>
    page.drawRectangle({ x, y: top - h, width: w, height: h, color: fill, borderColor: LINE, borderWidth: 0.6 });

  // Header: logo, QUOTE, gold rule.
  const logoW = 150, logoH = (logo.height / logo.width) * logoW;
  page.drawImage(logo, { x: M, y: y - logoH, width: logoW, height: logoH });
  drawRight("QUOTE", RIGHT, y - 30, { size: 26, f: bold, color: GREEN });
  y -= logoH + 6;
  page.drawLine({ start: { x: M, y }, end: { x: RIGHT, y }, thickness: 2, color: GOLD });
  y -= 10;

  // Details table: two label/value pairs per row.
  const rowH = 18, labelW = 80, leftW = WIDTH * 0.58, x2 = M + leftW;
  const details: [string, string, string, string][] = [
    ["Prepared for", q.owner?.name ?? "", "Quote number", q.ref],
    ["Property", q.property.address, "Date issued", shortDate(q.issuedAt)],
    ["Managed by", q.property.agency ?? "", "Valid until", q.validUntilText],
  ];
  for (const [l1, v1, l2, v2] of details) {
    const v1Lines = wrap(v1, font, 10, leftW - labelW - 2 * PAD);
    const h = Math.max(rowH, v1Lines.length * lh(10) + 5);
    box(M, y, labelW, h, PALE); box(M + labelW, y, leftW - labelW, h);
    box(x2, y, labelW, h, PALE); box(x2 + labelW, y, RIGHT - x2 - labelW, h);
    draw(l1, M + PAD, y - 13, { f: bold, color: GREEN });
    v1Lines.forEach((line, i) => draw(line, M + labelW + PAD, y - 13 - i * lh(10)));
    draw(l2, x2 + PAD, y - 13, { f: bold, color: GREEN });
    // Shrink a long value (e.g. "HSU-20261208-ROWL v2") to fit its cell.
    const room = RIGHT - x2 - labelW - 2 * PAD;
    draw(v2, x2 + labelW + PAD, y - 13, { size: Math.min(10, (10 * room) / Math.max(1, font.widthOfTextAtSize(clean(v2), 10))) });
    y -= h;
  }
  y -= 8;
  const draft = !q.termsReviewed && !q.termsApproved;
  if (draft) para("DRAFT TERMS: not yet reviewed. Not to be sent to an owner.", { f: bold, color: RED });

  // Scope and price.
  heading("Scope and price");
  const descW = WIDTH - PRICE_COL - 2 * PAD;
  const priceX = RIGHT - PRICE_COL;
  const headerRow = () => {
    page.drawRectangle({ x: M, y: y - rowH, width: WIDTH, height: rowH, color: GREEN });
    draw("Upgrade and scope", M + PAD, y - 13, { f: bold, color: WHITE });
    draw("Price (ex GST)", priceX + PAD, y - 13, { f: bold, color: WHITE });
    y -= rowH;
  };
  headerRow();
  type Row = { t: string; s: Style & { size: number }; amount?: string; amountBold?: boolean };
  for (const l of q.priced.lines) {
    const rebate = l.rebateCents !== null && l.rebateCents > 0;
    const rows: Row[] = [{ t: l.title, s: { f: bold, size: 10.5 }, amount: rebate ? undefined : money(l.exGstCents) }];
    for (const line of wrap(l.description, font, 9.5, descW)) if (line) rows.push({ t: line, s: { size: 9.5, color: GREY } });
    // This home's details, one "- " item each, continuation lines indented.
    for (const item of l.spec ?? []) {
      wrap(item, font, 9.5, descW - 12).forEach((line, n) => rows.push({ t: `${n === 0 ? "-  " : "    "}${line}`, s: { size: 9.5 } }));
    }
    if (rebate) {
      rows.push({ t: "Price before VEU discount", s: { size: 9.5, f: bold }, amount: money(l.exGstCents), amountBold: true });
      for (const line of wrap(`Less a Victorian Energy Upgrades (VEU) discount of ${money(l.rebateCents!)} (inc GST), taken off the total below *`, font, 9.5, descW))
        rows.push({ t: line, s: { size: 9.5 } });
      if (l.accreditedPerson) {
        for (const line of wrap(`* VEU discount provided by ${l.accreditedPerson.name}, ABN ${l.accreditedPerson.abn}, Accredited Person`, font, 8.5, descW))
          rows.push({ t: line, s: { size: 8.5, color: GREY } });
      }
    }
    const h = rows.reduce((sum, r) => sum + lh(r.s.size), 0) + 8;
    if (y - h < M + 24) { newPage(); headerRow(); }
    box(M, y, WIDTH - PRICE_COL, h); box(priceX, y, PRICE_COL, h);
    let ly = y - 4;
    for (const r of rows) {
      ly -= lh(r.s.size);
      const base = ly + (lh(r.s.size) - r.s.size) / 2;
      draw(r.t, M + PAD, base, r.s);
      if (r.amount) drawRight(r.amount, RIGHT - PAD, base, { f: r.amountBold ? bold : font });
    }
    y -= h;
  }

  // Totals, in the same table.
  const p = q.priced;
  const totalRow = (label: string, cents: number, o: { strong?: boolean; big?: boolean; fill?: RGB } = {}) => {
    const h = o.big ? 22 : rowH;
    need(h);
    box(M, y, WIDTH - PRICE_COL, h, o.fill); box(priceX, y, PRICE_COL, h, o.fill);
    const s: Style = { size: o.big ? 13 : 10, f: o.strong ? bold : font, color: o.big ? GREEN : INK };
    const ty = y - h / 2 - (s.size as number) * 0.33;
    drawRight(label, priceX - PAD, ty, s);
    drawRight(money(cents), RIGHT - PAD, ty, s);
    y -= h;
  };
  if (p.rebatesCents > 0) {
    // GST on the full price, then the VEU discounts off the GST-inclusive total (Blain, 14 Dec 2026).
    totalRow("Total before VEU discounts (ex GST)", p.subtotalCents);
    totalRow("GST (10%)", p.gstCents);
    totalRow("Total before VEU discounts (inc GST)", p.totalBeforeRebatesCents, { strong: true });
    totalRow("VEU discounts (inc GST)", -p.rebatesCents);
  } else {
    totalRow("Total (ex GST)", p.subtotalCents, { strong: true });
    totalRow("GST (10%)", p.gstCents);
  }
  totalRow("Total payable (inc GST)", p.totalCents, { strong: true, big: true, fill: PALE });
  if (p.depositCents) totalRow("Deposit payable on acceptance (inc GST)", p.depositCents, { strong: true });
  y -= 6;
  if (q.veuNote) para(q.veuNote, { size: 8.5, color: GREY });

  // About these upgrades.
  heading("About these upgrades");
  para(QUOTE_ABOUT);

  // Accept this quote.
  heading("Accept this quote");
  para("I am the owner of the property above, or authorised to act for the owner, and I accept this quote for the works described, on the terms below.");
  need(rowH + 60);
  const cols = [WIDTH * 0.32, WIDTH * 0.42, WIDTH * 0.26];
  let cx = M;
  ["Full name", "Signature", "Date"].forEach((label, i) => {
    box(cx, y, cols[i], rowH, PALE); box(cx, y - rowH, cols[i], 44);
    draw(label, cx + PAD, y - 13, { f: bold, color: GREEN });
    cx += cols[i];
  });
  y -= rowH + 44 + 6;
  para(`Prefer email? Reply to the message this quote came with: "I accept quote ${q.ref}", with your full name.`, { size: 9.5, color: GREY });

  // Terms: bold "n. Title." then the body, wrapped together.
  heading("Terms");
  para(`Terms version ${q.termsVersion}${draft ? " (DRAFT, not yet reviewed)" : ""}`, { size: 8, color: GREY, gap: 4 });
  for (const t of q.terms) {
    const head = `${t.n}. ${t.title}.`;
    const lines = wrap(`${head} ${t.body}`, font, 9, WIDTH - 15); // room for the bold heading
    lines.forEach((line, i) => {
      need(lh(9));
      if (i === 0 && line.startsWith(head)) {
        draw(head, M, y - 9, { size: 9, f: bold });
        draw(line.slice(head.length).trimStart(), M + bold.widthOfTextAtSize(head, 9) + 3, y - 9, { size: 9 });
      } else draw(line, M, y - 9, { size: 9 });
      y -= lh(9);
    });
    y -= 3;
  }

  const pages = doc.getPages();
  pages.forEach((pg, i) => {
    pg.drawText(clean(`${BUSINESS.name} is a trading name of ${BUSINESS.legal}, ABN ${BUSINESS.abn} · ${BUSINESS.web} · Quote ${q.ref}`), { x: M, y: 22, size: 7.5, font, color: GREY });
    const n = `Page ${i + 1} of ${pages.length}`;
    pg.drawText(n, { x: RIGHT - font.widthOfTextAtSize(n, 7.5), y: 22, size: 7.5, font, color: GREY });
  });
  return doc.save();
}
