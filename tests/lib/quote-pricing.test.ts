import { describe, expect, it } from "vitest";
import {
  defaultDraft, parseDraft, priceDraught, priceQuote, suggestedHours, wholeUnits,
  type DraftQuote, type DraftSection, type QuoteSettings,
} from "@/lib/quote-pricing";
import { specLines } from "@/lib/quote-pricing";

// Blain's rate card, 30 Nov 2026 (same as the migration's first quote_settings row).
const S: QuoteSettings = {
  crewLabel: "Trainer + worker",
  crewRateCents: 17000,
  hours: { base: 2, oneOver: 3, bothOver: 4, doorsOver: 3, windowsOver: 5 },
  vseal: { label: "V-seal", rollMetres: 50, rollCents: 5000 },
  other: { label: "Other sealer", rollMetres: 5, rollCents: 1700 },
  fulaseal: { label: "Fulaseal", ventsPerTube: 2, tubeCents: 1500 },
  sweepCents: 2500,
  materialsMarkupPct: 10,
  draughtMarginPct: 25,
  showerheadCents: 14000,
  validityDays: 30,
  depositDays: 7,
  accreditedPersons: { heating_cooling: { name: "Creditex Pty Ltd", abn: "76 105 513 040" }, insulation: { name: "", abn: "" } },
};

type Draught = Extract<DraftSection, { type: "draughtproofing" }>;
const draught = (over: Partial<Draught> = {}): Draught => ({
  type: "draughtproofing", workOrderId: "recDP", include: true, title: "Draughtproofing", description: "Seals",
  hours: 3, marginPct: 25, vents: 0,
  items: [{ id: "d1", label: "All doors", kind: "door", metres: 55.9, sealer: "vseal", sweeps: 8 }],
  ...over,
});
const quote = (sections: DraftSection[], extra: Partial<DraftQuote> = {}): DraftQuote => ({ sections, extras: [], depositCents: null, ...extra });

describe("draughtproofing", () => {
  it("prices Rosslyn's measurements at $1,050 ex GST / $1,155 inc GST", () => {
    const q = priceQuote(quote([draught()]), S, {});
    const b = q.lines[0].breakdown!;
    expect(b).toMatchObject({ labourCents: 51000, vsealRolls: 2, sweeps: 8, materialsCostCents: 30000, materialsSellCents: 33000, marginCents: 21000 });
    expect(q.lines[0].exGstCents).toBe(105000);
    expect(q).toMatchObject({ subtotalCents: 105000, gstCents: 10500, totalCents: 115500, problems: [] });
  });

  it("charges whole rolls and tubes, rounded up", () => {
    expect(wholeUnits(100, 50)).toBe(2);
    expect(wholeUnits(100.0000000001, 50)).toBe(2);
    expect(wholeUnits(100.01, 50)).toBe(3);
    expect(wholeUnits(0, 50)).toBe(0);
    const b = priceDraught(S, draught({
      items: [
        { id: "w1", label: "Window", kind: "window", metres: 6, sealer: "other", sweeps: 0 },
        { id: "d1", label: "Door", kind: "door", metres: 5, sealer: "vseal", sweeps: 1 },
      ],
      vents: 3,
    }));
    expect(b).toMatchObject({ otherRolls: 2, vsealRolls: 1, tubes: 2, sweeps: 1 });
    expect(b.materialsCostCents).toBe(2 * 1700 + 5000 + 2 * 1500 + 2500);
  });

  it("suggests 2, 3 or 4 hours from the doors and windows", () => {
    expect(suggestedHours(S, 3, 5)).toBe(2);
    expect(suggestedHours(S, 4, 5)).toBe(3);
    expect(suggestedHours(S, 3, 6)).toBe(3);
    expect(suggestedHours(S, 8, 6)).toBe(4);
  });

  it("uses the margin set on the quote", () => {
    expect(priceQuote(quote([draught({ marginPct: 40 })]), S, {}).lines[0].exGstCents).toBe(Math.round(84000 * 1.4));
  });
});

describe("showerheads and supplier work", () => {
  it("prices showerheads at cost plus margin (10% default, editable per quote), whole dollars", () => {
    const sec = { type: "showerhead" as const, workOrderId: "recSH", include: true, title: "Showerheads", description: "4-star", count: 2 };
    const q = priceQuote(quote([sec]), S, {});
    expect(q.lines[0].exGstCents).toBe(30800); // 2 x $140 x 1.10
    expect(q.totalCents).toBe(33880);
    expect(priceQuote(quote([{ ...sec, count: 1, marginPct: 30 }]), S, {}).lines[0].exGstCents).toBe(18200);
    expect(priceQuote(quote([{ ...sec, count: 1, marginPct: 33 }]), S, {}).lines[0].exGstCents).toBe(18600); // $186.20 -> $186
    expect(priceQuote(quote([{ ...sec, count: 1 }]), { ...S, showerheadMarginPct: 20 }, {}).lines[0].exGstCents).toBe(16800);
  });

  it("shows supplier work ex GST before the rebate, GST on that, then the VEU discount inc GST", () => {
    const q = priceQuote(
      quote([{ type: "supplier", workOrderId: "recHC", include: true, title: "Heating/Cooling", description: "Split system", activity: "Heating/Cooling" }]),
      S, { recHC: { clientPriceIncGst: 3300, veuDiscountIncGst: 1100, note: null } },
    );
    // $3,300 inc GST + $1,100 rebate = $4,400 before the rebate inc GST = $4,000 ex GST.
    expect(q.lines[0]).toMatchObject({ exGstCents: 400000, rebateCents: 110000, accreditedPerson: S.accreditedPersons.heating_cooling });
    expect(q).toMatchObject({ subtotalCents: 400000, gstCents: 40000, totalBeforeRebatesCents: 440000, rebatesCents: 110000, totalCents: 330000, problems: [] });
  });

  it("38 Koetong (Blain, 14 Dec 2026): GST on the full price, $5,130 rebate shown as is", () => {
    const q = priceQuote(
      quote([{ type: "supplier", workOrderId: "recHC", include: true, title: "Heating/Cooling", description: "Ducted", activity: "Heating/Cooling" }]),
      S, { recHC: { clientPriceIncGst: 20489.88, veuDiscountIncGst: 5130, note: null } },
    );
    expect(q).toMatchObject({ subtotalCents: 2329080, gstCents: 232908, totalBeforeRebatesCents: 2561988, rebatesCents: 513000, totalCents: 2048988 });
  });

  it("matches the terms draft example: $5,050 before rebates, $4,455 inc GST", () => {
    const q = priceQuote(
      quote([
        { type: "supplier", workOrderId: "recHC", include: true, title: "Heating/Cooling", description: "Split", activity: "Heating/Cooling" },
        { type: "supplier", workOrderId: "recIN", include: true, title: "Insulation", description: "Batts", activity: "Insulation" },
      ]),
      S, { recHC: { clientPriceIncGst: 3300, veuDiscountIncGst: 1100, note: null }, recIN: { clientPriceIncGst: 1155, veuDiscountIncGst: null, note: null } },
    );
    // Same total payable as before; GST is now shown on the full price and the rebate inc GST.
    expect(q).toMatchObject({ subtotalCents: 505000, gstCents: 50500, totalBeforeRebatesCents: 555500, rebatesCents: 110000, totalCents: 445500 });
  });

  it("blocks issuing without an Airtable price, or a VEU discount without an Accredited Person", () => {
    const sec = (activity: string): DraftSection => ({ type: "supplier", workOrderId: "recX", include: true, title: activity, description: "x", activity });
    expect(priceQuote(quote([sec("Insulation")]), S, {}).problems[0]).toMatch(/no accepted supplier quote/);
    expect(priceQuote(quote([sec("Insulation")]), S, { recX: { clientPriceIncGst: null, veuDiscountIncGst: null, note: "2 accepted supplier quotes in Airtable" } }).problems[0]).toMatch(/2 accepted/);
    expect(priceQuote(quote([sec("Insulation")]), S, { recX: { clientPriceIncGst: 1000, veuDiscountIncGst: 200, note: null } }).problems[0]).toMatch(/Accredited Person/);
  });
});

describe("quote totals", () => {
  it("adds extra lines, ignores unticked upgrades and checks the deposit", () => {
    const q = priceQuote(
      quote([draught(), { type: "showerhead", workOrderId: "recSH", include: false, title: "Showerheads", description: "x", count: 1 }],
        { extras: [{ id: "e1", description: "Discount", amountCents: -5000 }], depositCents: 200000 }),
      S, {},
    );
    expect(q.lines.map((l) => l.title)).toEqual(["Draughtproofing", "Discount"]);
    expect(q.subtotalCents).toBe(100000);
    expect(q.problems).toContain("The deposit is more than the total.");
  });
});

describe("drafts", () => {
  it("builds a first draft from the quote visit", () => {
    const d = defaultDraft(
      S,
      [{ id: "recDP", activity_type: "Draughtproofing" }, { id: "recSH", activity_type: "Showerheads" }, { id: "recIN", activity_type: "Insulation" }],
      [
        { work_order_id: "recDP", item: { id: "i1", kind: "door", label: "Front", details: { q_width_mm: "820", q_height_mm: "2040", q_needs: "Full perimeter", q_qty: "4" } } },
        { work_order_id: "recDP", item: { id: "i2", kind: "window", label: "Bed 1", details: { q_needs: "Nothing needed" } } },
        { work_order_id: "recDP", item: { id: "i3", kind: "vent", label: "Laundry", details: { q_needs: "yes" } } },
        { work_order_id: "recSH", item: { id: "i4", kind: "showerhead", label: "Main", details: {} } },
      ],
      { recIN: "R5.0 batts" },
    );
    const dp = d.sections[0] as Draught;
    expect(dp).toMatchObject({ hours: 3, marginPct: 25, vents: 1 });
    expect(dp.items).toEqual([{ id: "i1", label: "Front", kind: "door", qty: 4, metres: (2 * 2040 + 820) / 1000 * 4, sealer: "vseal", sweeps: 4 }]);
    expect(d.sections[1]).toMatchObject({ type: "showerhead", count: 1 });
    expect(d.sections[2]).toMatchObject({ type: "supplier", description: "R5.0 batts" });
  });

  it("keeps only known, sane values from the form", () => {
    const d = parseDraft({
      sections: [
        { type: "draughtproofing", workOrderId: "recDP", title: "DP", hours: -2, marginPct: "lots", vents: 2.6, items: [{ id: "a", kind: "evil", metres: -5, sealer: "x", sweeps: 2 }], hack: true },
        { type: "nope", workOrderId: "recX" },
        { type: "showerhead", title: "no id" },
      ],
      extras: [{ description: "Fee", amountCents: 1234.4 }],
      depositCents: -10,
    });
    expect(d.sections).toHaveLength(1);
    expect(d.sections[0]).toEqual({ type: "draughtproofing", workOrderId: "recDP", include: true, title: "DP", description: "", hours: 0, marginPct: 0, vents: 3, gasCheck: false, items: [{ id: "a", label: "", kind: "door", qty: 1, metres: 0, sealer: "vseal", sweeps: 2 }] });
    expect(d.extras).toEqual([{ id: "extra-0", description: "Fee", amountCents: 1234 }]);
    expect(d.depositCents).toBeNull();
  });
});

describe("spec lines (this home's details under the description)", () => {
  it("lists doors, sweeps, windows and vents with counts and names", () => {
    const lines = specLines({
      type: "draughtproofing", workOrderId: "w", include: true, title: "Draughtproofing", description: "", hours: 3, marginPct: 25, vents: 2,
      items: [
        { id: "1", label: "Back door", kind: "door", qty: 2, metres: 11.4, sealer: "vseal", sweeps: 2 },
        { id: "2", label: "Front door", kind: "door", qty: 1, metres: 0, sealer: "vseal", sweeps: 1 },
        { id: "3", label: "Living room", kind: "window", qty: 2, metres: 1.3, sealer: "vseal", sweeps: 0 },
        { id: "4", label: "Kitchen window", kind: "window", metres: 1.1, sealer: "vseal", sweeps: 0 },
      ],
    });
    expect(lines).toEqual([
      "Weather seals to 2 external doors: Back door x2",
      "3 door sweeps: Back door x2, Front door",
      "Weather seals to 3 windows: Living room x2, Kitchen window",
      "Sealing of 2 wall vents",
    ]);
  });

  it("names showerhead locations only when they match the count", () => {
    const base = { type: "showerhead" as const, workOrderId: "s", include: true, title: "Showerheads", description: "" };
    expect(specLines({ ...base, count: 2, locations: ["Main bathroom", "Ensuite"] })).toEqual(["2 showerheads supplied and installed: Main bathroom, Ensuite"]);
    expect(specLines({ ...base, count: 3, locations: ["Main bathroom"] })).toEqual(["3 showerheads supplied and installed"]);
  });
});

describe("pre-draughtproofing gas safety check", () => {
  it("adds its own $240 ex GST line when ticked, and nothing when not", () => {
    const s = S;
    const sec = { type: "draughtproofing" as const, workOrderId: "w", include: true, title: "Draughtproofing", description: "Seals", hours: 2, marginPct: 25, vents: 0,
      items: [{ id: "1", label: "Front door", kind: "door" as const, metres: 5, sealer: "vseal" as const, sweeps: 1 }] };
    const without = priceQuote({ sections: [sec], extras: [], depositCents: null }, s, {});
    const withCheck = priceQuote({ sections: [{ ...sec, gasCheck: true }], extras: [], depositCents: null }, s, {});
    expect(withCheck.lines).toHaveLength(2);
    expect(withCheck.lines[1]).toMatchObject({ title: "Pre-draughtproofing gas safety check", exGstCents: 24000 });
    expect(withCheck.subtotalCents - without.subtotalCents).toBe(24000);
    expect(priceQuote({ sections: [{ ...sec, gasCheck: true }], extras: [], depositCents: null }, { ...s, gasCheckCents: 26000 }, {}).lines[1].exGstCents).toBe(26000);
  });
});
