import { describe, expect, it } from "vitest";
import { MAIN_GROUP, groupInputs, jobOf, missingJobs, optionLetter, quoteGroups, type QuoteOption } from "@/lib/quote-groups";
import type { DraftQuote } from "@/lib/quote-pricing";

// Quote separately (11 Dec 2026): 38 Koetong Pde has heating/cooling quoted on its own and
// draughtproofing on the property's main quote.
const HC = { id: "recHC", activity_type: "Heating/Cooling", pipeline_status: "Tender Issued", quote_separately: true };
const DP = { id: "recDP", activity_type: "Draughtproofing", pipeline_status: "Tender Issued", quote_separately: false };
const SH = { id: "recSH", activity_type: "Showerheads", pipeline_status: "Client Quote Accepted", quote_separately: false };

const draft = (...ids: [string, boolean][]): DraftQuote => ({
  sections: ids.map(([workOrderId, include]) => ({ type: "supplier", workOrderId, include, title: "x", description: "x", activity: "x" })),
  extras: [], depositCents: null,
});

describe("quote groups", () => {
  it("puts unticked jobs on one quote and each ticked job on its own", () => {
    const groups = quoteGroups([DP, HC]);
    expect(groups.map((g) => g.key)).toEqual([MAIN_GROUP, "wo:recHC"]);
    expect(groups[0].workOrders.map((w) => w.id)).toEqual(["recDP"]);
    expect(groups[1].label).toBe("Heating/Cooling (quoted separately)");
    expect(quoteGroups([DP]).map((g) => g.label)).toEqual(["All jobs"]);
    expect(quoteGroups([HC]).map((g) => g.key)).toEqual(["wo:recHC"]);
  });

  it("won't issue the main quote while it leaves out an open job", () => {
    const [main] = quoteGroups([DP, SH, HC]);
    expect(missingJobs(draft(["recDP", false]), main)).toHaveLength(1);
    expect(missingJobs(draft(["recDP", false]), main)[0]).toMatch(/Draughtproofing isn't on this quote/);
    expect(missingJobs(draft(["recDP", true]), main)).toEqual([]); // showerheads already accepted: not needed
  });

  it("a separate job's quote only needs that job", () => {
    const sep = quoteGroups([DP, HC])[1];
    expect(missingJobs(draft(["recHC", true]), sep)).toEqual([]);
    expect(missingJobs(draft(["recHC", false]), sep)).toHaveLength(1);
  });
});

// Quote options (22 Dec 2026): Koetong's heating/cooling had four supplier quotes at once.
describe("quote options", () => {
  const opt = (id: string, quoteNo: string | null, price: number | null, status = "Submitted", workOrderId = "recHC"): QuoteOption =>
    ({ id, workOrderId, quoteNo, status, clientPriceIncGst: price, veuDiscountIncGst: null, description: `words ${quoteNo}` });

  it("gives each priced supplier quote its own group, in quote-number order", () => {
    const groups = quoteGroups([DP, HC], [opt("recO3", "472", 7623, "Accepted"), opt("recO1", "456", 20489.88), opt("recO2", "1000", 8212.45)]);
    expect(groups.map((g) => g.key)).toEqual([MAIN_GROUP, "wo:recHC:recO1", "wo:recHC:recO3", "wo:recHC:recO2"]);
    expect(groups[2].label).toContain("472: $7,623.00");
  });

  it("leaves out unpriced, declined and unsent quotes, and falls back to one quote for the job", () => {
    const none = [opt("recO1", "1", null), opt("recO2", "2", 0), opt("recO3", "3", 100, "Declined"), opt("recO4", "4", 100, "Sent")];
    expect(quoteGroups([HC], none).map((g) => g.key)).toEqual(["wo:recHC"]);
  });

  it("doesn't split jobs on the main quote, or HSU's own draughtproofing", () => {
    expect(quoteGroups([{ ...HC, quote_separately: false }], [opt("recO1", "1", 100)]).map((g) => g.key)).toEqual([MAIN_GROUP]);
    expect(quoteGroups([{ ...DP, quote_separately: true }], [opt("recO1", "1", 100, "Accepted", "recDP")]).map((g) => g.key)).toEqual(["wo:recDP"]);
  });

  it("prices and words an option from its own supplier quote, not the Accepted one", () => {
    const [g] = quoteGroups([HC], [opt("recO1", "456", 20489.88)]);
    const accepted = { recHC: { clientPriceIncGst: 7623, veuDiscountIncGst: null, note: null } };
    const r = groupInputs(g, accepted, { recHC: "accepted words" });
    expect(r.prices.recHC.clientPriceIncGst).toBe(20489.88);
    expect(r.descriptions.recHC).toBe("words 456");
    expect(accepted.recHC.clientPriceIncGst).toBe(7623);
  });

  it("letters options in the order issued, keeps them across versions, and never reuses one", () => {
    const issued = [
      { quote_group: "wo:recHC", letter: null }, // issued before options existed
      { quote_group: "wo:recHC:recO1", letter: "A" },
      { quote_group: "wo:recHC:recO2", letter: "B" },
      { quote_group: "wo:recIN:recO9", letter: "C" }, // another job
    ];
    expect(optionLetter("wo:recHC:recO1", [])).toBe("A");
    expect(optionLetter("wo:recHC:recO2", issued)).toBe("B");
    expect(optionLetter("wo:recHC:recO3", issued)).toBe("C");
  });

  it("knows which job a group belongs to", () => {
    expect([MAIN_GROUP, "wo:recHC", "wo:recHC:recO1"].map(jobOf)).toEqual([null, "recHC", "recHC"]);
  });
});
