// Owner quote pricing (stage 1, 30 Nov 2026). Pure functions, used by the builder's live
// preview and by Issue, so the owner sees exactly what Blain previewed. Money is whole cents.
// Rules (Blain, 30 Nov 2026; HSU_Portal_Owner_Quote_Discussion.md):
// - Draughtproofing = (hours x crew rate + materials at cost in whole rolls/tubes x (1 + markup))
//   x (1 + margin). Hours 2; 3 if more than 3 doors OR more than 5 windows; 4 if both.
// - Showerheads: a flat price each (margin included).
// - Insulation, heating/cooling and anything else tendered: Client Price and VEU discount from
//   Airtable, never recalculated here. Margin is in Airtable (on the price before the rebate, less the rebate; 14 Dec 2026).
// - Lines are shown ex GST and BEFORE any VEU rebate. GST is added once, to that full subtotal,
//   and the VEU rebates are then taken off the GST-inclusive total as they are (inc GST), so the
//   owner sees the real rebate figure (Blain, 14 Dec 2026). Same total as before, shown honestly.

import { qty, quoteValues, sealMetres, sweeps, type QItem } from "./quote-visit";

export type QuoteSettings = {
  crewLabel: string;
  crewRateCents: number;
  hours: { base: number; oneOver: number; bothOver: number; doorsOver: number; windowsOver: number };
  vseal: { label: string; rollMetres: number; rollCents: number };
  other: { label: string; rollMetres: number; rollCents: number };
  fulaseal: { label: string; ventsPerTube: number; tubeCents: number };
  sweepCents: number;
  materialsMarkupPct: number;
  draughtMarginPct: number;
  showerheadCents: number; // cost per showerhead, supplied and installed (Blain, 8 Dec 2026: $140 is cost, margin goes on top)
  showerheadMarginPct?: number; // default margin on showerheads; older rate cards lack it (then 10%)
  gasCheckCents?: number; // pre-draughtproofing gas safety check, ex GST, margin included (8 Dec 2026); older rate cards lack it
  validityDays: number;
  depositDays: number;
  accreditedPersons: Record<string, { name: string; abn: string }>;
};

export type Sealer = "vseal" | "other";
// qty: how many identical doors/windows the row stands for (metres already include it). Only used for the spec list.
export type DraughtItem = { id: string; label: string; kind: "door" | "window"; qty?: number; metres: number; sealer: Sealer; sweeps: number };

export type DraftSection =
  | {
      type: "draughtproofing"; workOrderId: string; include: boolean; title: string; description: string;
      hours: number; marginPct: number; items: DraughtItem[]; vents: number;
      // Gas appliances, no gas safety check in the last 6 months and none due before the next lease: adds its own line.
      gasCheck?: boolean;
    }
  | { type: "showerhead"; workOrderId: string; include: boolean; title: string; description: string; count: number; locations?: string[]; marginPct?: number }
  | { type: "supplier"; workOrderId: string; include: boolean; title: string; description: string; activity: string };

export type DraftExtra = { id: string; description: string; amountCents: number };
export type DraftQuote = { sections: DraftSection[]; extras: DraftExtra[]; depositCents: number | null };

export type SupplierPrice = { clientPriceIncGst: number | null; veuDiscountIncGst: number | null; note: string | null };

export type DraughtBreakdown = {
  labourCents: number; hours: number;
  vsealMetres: number; vsealRolls: number; otherMetres: number; otherRolls: number;
  vents: number; tubes: number; sweeps: number;
  materialsCostCents: number; materialsSellCents: number; marginPct: number; marginCents: number;
};

export type PricedLine = {
  workOrderId: string | null;
  title: string;
  description: string;
  exGstCents: number; // the line's price ex GST, before any VEU rebate
  rebateCents: number | null; // VEU rebate INC GST, positive, taken off the inc-GST total
  accreditedPerson: { name: string; abn: string } | null;
  spec?: string[]; // this home's details (counts and locations), shown under the general description
  breakdown: DraughtBreakdown | null; // admin only; never shown to the owner
};

export type PricedQuote = {
  lines: PricedLine[];
  subtotalCents: number; // ex GST, before rebates
  gstCents: number; // 10% of subtotalCents
  totalBeforeRebatesCents: number; // inc GST
  rebatesCents: number; // inc GST, positive
  totalCents: number; // payable, inc GST
  depositCents: number | null;
  problems: string[]; // anything here blocks Issue
};

const round = (n: number) => Math.round(n);
/** Whole rolls/tubes, rounded up; the epsilon stops 100.0000001 m becoming 3 rolls of 50 m. */
export const wholeUnits = (amount: number, perUnit: number) => (amount > 0 && perUnit > 0 ? Math.ceil(amount / perUnit - 1e-9) : 0);

export function suggestedHours(s: QuoteSettings, doors: number, windows: number): number {
  const d = doors > s.hours.doorsOver, w = windows > s.hours.windowsOver;
  return d && w ? s.hours.bothOver : d || w ? s.hours.oneOver : s.hours.base;
}

export function priceDraught(s: QuoteSettings, sec: Extract<DraftSection, { type: "draughtproofing" }>): DraughtBreakdown {
  const vsealMetres = sec.items.filter((i) => i.sealer === "vseal").reduce((t, i) => t + i.metres, 0);
  const otherMetres = sec.items.filter((i) => i.sealer === "other").reduce((t, i) => t + i.metres, 0);
  const sweepCount = sec.items.reduce((t, i) => t + i.sweeps, 0);
  const vsealRolls = wholeUnits(vsealMetres, s.vseal.rollMetres);
  const otherRolls = wholeUnits(otherMetres, s.other.rollMetres);
  const tubes = wholeUnits(sec.vents, s.fulaseal.ventsPerTube);
  const materialsCostCents = vsealRolls * s.vseal.rollCents + otherRolls * s.other.rollCents + tubes * s.fulaseal.tubeCents + sweepCount * s.sweepCents;
  const materialsSellCents = round(materialsCostCents * (1 + s.materialsMarkupPct / 100));
  const labourCents = round(sec.hours * s.crewRateCents);
  // The line total is rounded to the nearest whole dollar (Blain, 8 Dec 2026); the margin takes up the difference.
  const costCents = labourCents + materialsSellCents;
  const marginCents = round((costCents * (1 + sec.marginPct / 100)) / 100) * 100 - costCents;
  return {
    labourCents, hours: sec.hours, vsealMetres, vsealRolls, otherMetres, otherRolls, vents: sec.vents, tubes, sweeps: sweepCount,
    materialsCostCents, materialsSellCents, marginPct: sec.marginPct, marginCents,
  };
}

/** Airtable activity -> accredited persons key. */
export function apKey(activity: string): string | null {
  const a = activity.trim().toLowerCase();
  if (a.includes("insulation")) return "insulation";
  if (a.includes("heating") || a.includes("cooling")) return "heating_cooling";
  return null;
}

export const SHOWERHEAD_MARGIN_DEFAULT_PCT = 10; // Blain, 8 Dec 2026
/** This quote's showerhead margin: the quote's own, else the rate card's, else 10%. */
export const showerMargin = (sec: { marginPct?: number }, s: QuoteSettings) =>
  sec.marginPct ?? s.showerheadMarginPct ?? SHOWERHEAD_MARGIN_DEFAULT_PCT;

/** Pre-draughtproofing gas safety check (Blain, 8 Dec 2026): $240 ex GST unless the rate card says otherwise. */
export const GAS_CHECK_DEFAULT_CENTS = 24000;
export const GAS_CHECK_TITLE = "Pre-draughtproofing gas safety check";
const GAS_CHECK_TEXT =
  "Gas safety check of the home's gas appliances by a licensed gasfitter before draughtproofing, as no check has been done in the last 6 months and none is due before the next lease.";

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
/** "Weather seals to 3 external doors: Back door x2, Front door" */
function withNames(head: string, list: { label: string; n: number }[]): string {
  const names = list.filter((x) => x.label.trim()).map((x) => (x.n > 1 ? `${x.label.trim()} x${x.n}` : x.label.trim())).join(", ");
  return names ? `${head}: ${names}` : head;
}

/**
 * This home's details for a quote line, from the builder rows (Blain, 8 Dec 2026). The description is
 * the general wording for the upgrade type; these lines say what is being done at this property.
 */
export function specLines(sec: DraftSection): string[] {
  if (sec.type === "draughtproofing") {
    const out: string[] = [];
    const q = (i: DraughtItem) => Math.max(1, Math.round(i.qty ?? 1));
    const total = (l: { n: number }[]) => l.reduce((t, x) => t + x.n, 0);
    // A door with only a sweep (no seal metres) is listed under sweeps, not seals.
    const doors = sec.items.filter((i) => i.kind === "door" && (i.metres > 0 || i.sweeps === 0)).map((i) => ({ label: i.label, n: q(i) }));
    const swept = sec.items.filter((i) => i.kind === "door" && i.sweeps > 0).map((i) => ({ label: i.label, n: i.sweeps }));
    const windows = sec.items.filter((i) => i.kind === "window").map((i) => ({ label: i.label, n: q(i) }));
    if (doors.length) out.push(withNames(`Weather seals to ${plural(total(doors), "external door")}`, doors));
    if (swept.length) out.push(withNames(`${plural(total(swept), "door sweep")}`, swept));
    if (windows.length) out.push(withNames(`Weather seals to ${plural(total(windows), "window")}`, windows));
    if (sec.vents > 0) out.push(`Sealing of ${plural(sec.vents, "wall vent")}`);
    return out;
  }
  if (sec.type === "showerhead") {
    if (sec.count <= 0) return [];
    const locs = (sec.locations ?? []).map((l) => l.trim()).filter(Boolean);
    return [`${plural(sec.count, "showerhead")} supplied and installed${locs.length === sec.count ? `: ${locs.join(", ")}` : ""}`];
  }
  return [];
}

export function priceQuote(draft: DraftQuote, s: QuoteSettings, prices: Record<string, SupplierPrice>): PricedQuote {
  const lines: PricedLine[] = [];
  const problems: string[] = [];

  for (const sec of draft.sections) {
    if (!sec.include) continue;
    const base = { workOrderId: sec.workOrderId, title: sec.title.trim() || "Upgrade", description: sec.description.trim(), spec: specLines(sec) };
    if (sec.type === "draughtproofing") {
      const b = priceDraught(s, sec);
      if (sec.hours <= 0) problems.push(`${base.title}: hours must be more than 0.`);
      if (!sec.items.length && !sec.vents) problems.push(`${base.title}: nothing to seal. Add measurements on the quote visit page, or untick it.`);
      lines.push({ ...base, exGstCents: b.labourCents + b.materialsSellCents + b.marginCents, rebateCents: null, accreditedPerson: null, breakdown: b });
      if (sec.gasCheck) {
        lines.push({
          workOrderId: sec.workOrderId, title: GAS_CHECK_TITLE, description: GAS_CHECK_TEXT, spec: [],
          exGstCents: s.gasCheckCents ?? GAS_CHECK_DEFAULT_CENTS, rebateCents: null, accreditedPerson: null, breakdown: null,
        });
      }
    } else if (sec.type === "showerhead") {
      if (sec.count <= 0) problems.push(`${base.title}: how many showerheads?`);
      // Cost plus margin, rounded to the whole dollar like draughtproofing.
      const costCents = sec.count * s.showerheadCents;
      const pct = showerMargin(sec, s);
      lines.push({ ...base, exGstCents: round((costCents * (1 + pct / 100)) / 100) * 100, rebateCents: null, accreditedPerson: null, breakdown: null });
    } else {
      const p = prices[sec.workOrderId];
      if (!p || p.clientPriceIncGst === null) {
        problems.push(`${base.title}: ${p?.note ?? "no accepted supplier quote with a Client Price in Airtable"}. Sync after accepting it in Airtable.`);
        lines.push({ ...base, exGstCents: 0, rebateCents: null, accreditedPerson: null, breakdown: null });
        continue;
      }
      const inc = round(p.clientPriceIncGst * 100);
      const veu = round((p.veuDiscountIncGst ?? 0) * 100);
      const ex = round(inc / 1.1);
      let ap: { name: string; abn: string } | null = null;
      if (veu > 0) {
        const key = apKey(sec.activity);
        ap = key ? s.accreditedPersons[key] ?? null : null;
        if (!ap || !ap.name.trim() || !ap.abn.trim()) problems.push(`${base.title}: has a VEU discount, but no Accredited Person name and ABN in the quote settings.`);
      }
      // Price before the rebate, ex GST: (Client Price inc GST + rebate inc GST) / 1.1.
      lines.push({ ...base, exGstCents: veu > 0 ? round((inc + veu) / 1.1) : ex, rebateCents: veu > 0 ? veu : null, accreditedPerson: veu > 0 ? ap : null, breakdown: null });
    }
    if (!base.description) problems.push(`${base.title}: add a description of the work.`);
  }

  for (const e of draft.extras) {
    if (!e.description.trim() && e.amountCents === 0) continue;
    if (!e.description.trim()) problems.push("An extra line has no description.");
    lines.push({ workOrderId: null, title: e.description.trim() || "Extra", description: "", exGstCents: e.amountCents, rebateCents: null, accreditedPerson: null, breakdown: null });
  }

  if (!lines.length) problems.push("The quote has no lines.");
  const subtotalCents = lines.reduce((t, l) => t + l.exGstCents, 0);
  const rebatesCents = lines.reduce((t, l) => t + (l.rebateCents ?? 0), 0);
  const gstCents = round(subtotalCents * 0.1);
  const totalBeforeRebatesCents = subtotalCents + gstCents;
  const totalCents = totalBeforeRebatesCents - rebatesCents;
  if (totalCents < 0) problems.push("The total is below zero.");
  const depositCents = draft.depositCents && draft.depositCents > 0 ? draft.depositCents : null;
  if (depositCents && depositCents > totalCents) problems.push("The deposit is more than the total.");

  return { lines, subtotalCents, gstCents, totalBeforeRebatesCents, rebatesCents, totalCents, depositCents, problems };
}

const DEFAULT_TEXT: Record<string, string> = {
  draughtproofing: "Supply and fit weather seals to external doors and windows, door sweeps where needed, and sealing of unsealed wall vents (vents serving gas appliances are left open). Includes a check that doors and windows still open and close normally. Excludes repairs to damaged frames, doors or windows.",
  showerhead: "Supply and install 4-star WELS-rated showerhead(s), including removal and disposal of the old showerhead. Excludes plumbing repairs beyond the showerhead connection.",
};

/** Priced from a supplier's quote (insulation, heating/cooling…), not from HSU's own rate card. */
export function isSupplierJob(activity: string | null): boolean {
  const a = (activity ?? "").trim().toLowerCase();
  return !a.startsWith("draught") && !a.startsWith("shower");
}

/** A first draft from the quote visit and Airtable. Blain edits it before issuing. */
export function defaultDraft(
  s: QuoteSettings,
  workOrders: { id: string; activity_type: string | null }[],
  items: { work_order_id: string; item: QItem }[],
  descriptions: Record<string, string | null>,
): DraftQuote {
  const sections: DraftSection[] = [];
  for (const w of workOrders) {
    const activity = w.activity_type ?? "Upgrade";
    const a = activity.trim().toLowerCase();
    const its = items.filter((i) => i.work_order_id === w.id).map((i) => i.item);
    const desc = descriptions[w.id]?.trim() || "";
    if (a.startsWith("draught")) {
      const ds: DraughtItem[] = [];
      let doors = 0, windows = 0, vents = 0;
      for (const i of its) {
        const v = quoteValues(i.details);
        if (i.kind === "vent") { if (v.needs === "yes") vents++; continue; }
        if (i.kind !== "door" && i.kind !== "window") continue;
        if (!v.needs || v.needs === "Nothing needed") continue;
        if (i.kind === "door") doors += qty(v); else windows += qty(v);
        ds.push({ id: i.id, label: i.label, kind: i.kind, qty: qty(v), metres: sealMetres(i.kind, v) ?? 0, sealer: "vseal", sweeps: sweeps(i.kind, v)?.count ?? 0 });
      }
      sections.push({
        type: "draughtproofing", workOrderId: w.id, include: true, title: "Draughtproofing", description: desc || DEFAULT_TEXT.draughtproofing,
        hours: suggestedHours(s, doors, windows), marginPct: s.draughtMarginPct, items: ds, vents,
      });
    } else if (a.startsWith("shower")) {
      sections.push({ type: "showerhead", workOrderId: w.id, include: true, title: "Showerheads", description: desc || DEFAULT_TEXT.showerhead, marginPct: showerMargin({}, s), count: its.filter((i) => i.kind === "showerhead").length, locations: its.filter((i) => i.kind === "showerhead").map((i) => i.label) });
    } else {
      sections.push({ type: "supplier", workOrderId: w.id, include: true, title: activity, description: desc, activity });
    }
  }
  return { sections, extras: [], depositCents: null };
}

const str = (v: unknown, max = 4000) => (typeof v === "string" ? v.slice(0, max) : "");
const nonNeg = (v: unknown, max = 1e9) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(v, max) : 0);
const int = (v: unknown, max = 1e9) => Math.round(nonNeg(v, max));
const cents = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(-1e9, Math.min(1e9, Math.round(v))) : 0);

/**
 * Drafts saved before 8 Dec 2026 have no door/window quantities or showerhead locations. Fill them in
 * from the quote visit (by item id) so the spec list is right without rebuilding the draft.
 */
export function fillFromVisit(raw: unknown, items: { work_order_id: string; item: QItem }[]): unknown {
  const o = (raw ?? {}) as { sections?: Record<string, unknown>[] };
  if (!Array.isArray(o.sections)) return raw;
  const byId = new Map(items.map((i) => [i.item.id, i.item]));
  return {
    ...o,
    sections: o.sections.map((sec) => {
      if (sec?.type === "draughtproofing" && Array.isArray(sec.items)) {
        return { ...sec, items: sec.items.map((it: Record<string, unknown>) => {
          const v = it && it.qty === undefined ? byId.get(String(it.id)) : undefined;
          return v ? { ...it, qty: qty(quoteValues(v.details)) } : it;
        }) };
      }
      if (sec?.type === "showerhead" && sec.locations === undefined) {
        return { ...sec, locations: items.filter((i) => i.work_order_id === sec.workOrderId && i.item.kind === "showerhead").map((i) => i.item.label) };
      }
      return sec;
    }),
  };
}

/** Rebuild a draft from untrusted JSON (the builder form), keeping only known, sane values. */
export function parseDraft(input: unknown): DraftQuote {
  const o = (input ?? {}) as Record<string, unknown>;
  const sections: DraftSection[] = [];
  for (const raw of Array.isArray(o.sections) ? o.sections.slice(0, 20) : []) {
    const r = (raw ?? {}) as Record<string, unknown>;
    const common = { workOrderId: str(r.workOrderId, 40), include: r.include !== false, title: str(r.title, 120), description: str(r.description) };
    if (!common.workOrderId) continue;
    if (r.type === "draughtproofing") {
      const items: DraughtItem[] = (Array.isArray(r.items) ? r.items.slice(0, 200) : []).map((x) => {
        const i = (x ?? {}) as Record<string, unknown>;
        return { id: str(i.id, 60), label: str(i.label, 120), kind: i.kind === "window" ? "window" : "door", qty: Math.max(1, int(i.qty, 100)), metres: nonNeg(i.metres, 10000), sealer: i.sealer === "other" ? "other" : "vseal", sweeps: int(i.sweeps, 100) };
      });
      sections.push({ type: "draughtproofing", ...common, hours: nonNeg(r.hours, 100), marginPct: nonNeg(r.marginPct, 500), items, vents: int(r.vents, 500), gasCheck: r.gasCheck === true });
    } else if (r.type === "showerhead") {
      sections.push({ type: "showerhead", ...common, count: int(r.count, 100), ...(r.marginPct === undefined ? {} : { marginPct: nonNeg(r.marginPct, 500) }), locations: (Array.isArray(r.locations) ? r.locations.slice(0, 50) : []).map((l) => str(l, 120)) });
    } else if (r.type === "supplier") {
      sections.push({ type: "supplier", ...common, activity: str(r.activity, 80) });
    }
  }
  const extras: DraftExtra[] = (Array.isArray(o.extras) ? o.extras.slice(0, 20) : []).map((x, n) => {
    const e = (x ?? {}) as Record<string, unknown>;
    return { id: str(e.id, 60) || `extra-${n}`, description: str(e.description, 300), amountCents: cents(e.amountCents) };
  });
  const dep = cents(o.depositCents);
  return { sections, extras, depositCents: dep > 0 ? dep : null };
}

export const money = (cents: number) =>
  `${cents < 0 ? "-" : ""}$${(Math.abs(cents) / 100).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
