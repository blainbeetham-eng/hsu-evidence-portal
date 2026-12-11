import { describe, expect, it } from "vitest";
import { MAIN_GROUP, missingJobs, quoteGroups } from "@/lib/quote-groups";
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
