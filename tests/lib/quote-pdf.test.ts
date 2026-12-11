import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { buildQuotePdf, jobCode, quoteRef, streetCode, type QuoteSnapshot } from "@/lib/quote-pdf";
import { quoteTerms, VEU_NOTE } from "@/lib/quote-terms";

const snapshot: QuoteSnapshot = {
  number: 12, version: 2, ref: quoteRef("20A Rosslyn St, Hawthorn East", "2026-11-30T05:00:00.000Z", 2),
  issuedAt: "2026-11-30T05:00:00.000Z", issuedOn: "30 Nov 2026, 4:00 pm", validUntil: "2026-12-30", validUntilText: "30 Dec 2026",
  property: { address: "20A Rosslyn St, Hawthorn East", agency: "Marshall White" },
  owner: { name: "Test Owner", email: "owner@example.com" },
  priced: {
    lines: [
      { workOrderId: "recDP", title: "Draughtproofing", description: "Seals on doors and windows – “quoted” …", exGstCents: 105000, beforeRebateCents: null, rebateCents: null, accreditedPerson: null, breakdown: null },
      { workOrderId: "recHC", title: "Heating/Cooling", description: "Split system", exGstCents: 300000, beforeRebateCents: 400000, rebateCents: 100000, accreditedPerson: { name: "Creditex Pty Ltd", abn: "76 105 513 040" }, breakdown: null },
    ],
    subtotalBeforeRebatesCents: 505000, rebatesCents: 100000, subtotalCents: 405000, gstCents: 40500, totalCents: 445500, depositCents: 50000, problems: [],
  },
  termsVersion: "draft-2026-11-30", termsReviewed: false,
  terms: quoteTerms({ validityDays: 30, depositCents: 50000, depositDays: 7, agency: "Marshall White", hasRebate: true }),
  veuNote: VEU_NOTE, settingsId: 1,
};

describe("quote PDF", () => {
  it("numbers quotes HSU-<first issue date>-<street>, then v2", () => {
    expect(quoteRef("31 Grandview Ave, Glen Iris 3146", "2026-10-29T03:00:00.000Z", 1)).toBe("HSU-20261029-GRAN");
    expect(quoteRef("20A Rosslyn St", "2026-11-30T14:30:00.000Z", 2)).toBe("HSU-20261201-ROSS v2"); // Melbourne date
    expect(streetCode("1/4 Rowland Street, Kew, VIC, 3101")).toBe("ROWL");
    expect(streetCode("Unit 3, 12 Smith St")).toBe("SMIT");
    expect(streetCode("Unit 3 12 O'Brien St, Kew")).toBe("OBRI");
    expect(streetCode("204/7A Remington Drive, Highett")).toBe("REMI");
    // A job quoted separately gets a code, so its number differs from the property's other quote.
    expect(quoteRef("38 Koetong Parade, Mount Eliza", "2026-12-11T01:00:00.000Z", 1, jobCode("Heating/Cooling"))).toBe("HSU-20261211-KOET-HC");
    expect(quoteRef("38 Koetong Parade", "2026-12-11T01:00:00.000Z", 2, jobCode("Insulation"))).toBe("HSU-20261211-KOET-INS v2");
  });

  it("builds a PDF with the quote page and the terms", async () => {
    const bytes = await buildQuotePdf(snapshot);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getTitle()).toBe("Quote HSU-20261130-ROSS v2 - 20A Rosslyn St, Hawthorn East");
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(2);
  });

  it("puts the deposit, the agency and the rebate rule in the terms", () => {
    const body = snapshot.terms.map((t) => t.body).join(" ");
    expect(body).toMatch(/deposit of \$500\.00 \(inc GST\) is payable within 7 days/);
    expect(body).toMatch(/Marshall White/);
    expect(body).toMatch(/you pay the difference/);
    expect(body).toMatch(/You pay nothing extra if it wasn't approved because of an error by HomeStar Upgrades/);
    expect(quoteTerms({ validityDays: 30, depositCents: null, depositDays: 7, agency: null, hasRebate: false }).map((t) => t.body).join(" ")).not.toMatch(/deposit/i);
  });
});
