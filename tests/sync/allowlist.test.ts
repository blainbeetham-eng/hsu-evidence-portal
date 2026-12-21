import { describe, expect, it } from "vitest";
import { FORBIDDEN_FIELD_IDS, FORBIDDEN_TABLE_IDS, QUOTE_TABLES, TABLES, fieldIds, type TableKey } from "@/lib/airtable/allowlist";
import { mapWorkOrderPrices } from "@/lib/airtable/map";

// Owner quotes (30 Nov 2026): the only sell-side fields allowed, all into an admin-only table.
const QUOTE_ALLOWED = ["fldw0Yq0RLea4qc6L", "fldE7wKYrUvxvlp6p", "fldaPCmFVSCSKDOqU", "fldjx417Z2ELIJuoT"];

describe("owner-quote allowlist", () => {
  it("is exactly Client Price (Inc GST), VEU Discount (Inc GST), Quote Description and Quote separately on Work Orders", () => {
    expect(Object.keys(QUOTE_TABLES)).toEqual(["workOrderPrices", "quoteOptions"]);
    expect(QUOTE_TABLES.workOrderPrices.tableId).toBe(TABLES.workOrders.tableId);
    expect(fieldIds("workOrderPrices").sort()).toEqual([...QUOTE_ALLOWED].sort());
  });

  it("reads exactly six owner-facing fields of Supplier quotes, never the supplier's price or margin (22 Dec 2026)", () => {
    expect(QUOTE_TABLES.quoteOptions.tableId).toBe("tbltrTGPVz11nE2Dg");
    expect(fieldIds("quoteOptions").sort()).toEqual([
      "fldghTsWNYe0Yb4AV", "fldRuKgcbY6zG7tqA", "fld4r1WFaWMvofvoc", "flda8uerFvFaTkGjd", "fldKOoPF2hUxDuEOa", "fldd0UcfNkJvvtj8J",
    ].sort());
    for (const id of fieldIds("quoteOptions")) expect(FORBIDDEN_FIELD_IDS).not.toContain(id);
    for (const id of ["fldwh5mHjL05F15Fb", "fldgAn19x4Kjwdwyq", "fldb8eSIuZesTGzsl"]) expect(FORBIDDEN_FIELD_IDS).toContain(id);
  });

  it("Work Order prices never reach supplier cost, margin or the Supplier quotes table", () => {
    expect(FORBIDDEN_TABLE_IDS).not.toContain(QUOTE_TABLES.workOrderPrices.tableId);
    const stillForbidden = FORBIDDEN_FIELD_IDS.filter((f) => !QUOTE_ALLOWED.includes(f));
    for (const id of fieldIds("workOrderPrices")) expect(stillForbidden).not.toContain(id);
    for (const key of Object.keys(QUOTE_TABLES.workOrderPrices.fields)) expect(key).not.toMatch(/cost|margin|supplier|amount/i);
  });

  it("maps one accepted quote, and refuses to guess when there are several", () => {
    const f = QUOTE_TABLES.workOrderPrices.fields;
    const one = mapWorkOrderPrices({ id: "recW1", createdTime: "", fields: { [f.clientPriceIncGst]: [3300], [f.veuDiscountIncGst]: [0] } }, "t");
    expect(one).toMatchObject({ client_price_inc_gst: 3300, veu_discount_inc_gst: null, price_note: null });
    const two = mapWorkOrderPrices({ id: "recW1", createdTime: "", fields: { [f.clientPriceIncGst]: [3300, 4400] } }, "t");
    expect(two).toMatchObject({ client_price_inc_gst: null, price_note: "2 accepted supplier quotes in Airtable" });
  });
});

const tables = Object.keys(TABLES) as TableKey[];

describe("Airtable allowlist", () => {
  it("never requests the Supplier quotes table", () => {
    for (const t of tables) expect(FORBIDDEN_TABLE_IDS).not.toContain(TABLES[t].tableId);
  });

  it("never requests a cost, margin, price, quote or subsidy field", () => {
    for (const t of tables) {
      for (const id of fieldIds(t)) expect(FORBIDDEN_FIELD_IDS, `${t}.${id}`).not.toContain(id);
    }
  });

  it("uses no field key whose name suggests money", () => {
    for (const t of tables) {
      for (const key of Object.keys(TABLES[t].fields)) {
        expect(key, `${t}.${key}`).not.toMatch(/cost|margin|price|quote|amount|subsidy|invoice|xero/i);
      }
    }
  });

  it("has well-formed, unique Airtable IDs", () => {
    const all = tables.flatMap(fieldIds);
    for (const id of all) expect(id).toMatch(/^fld[A-Za-z0-9]{14}$/);
    expect(new Set(all).size).toBe(all.length);
    for (const t of tables) expect(TABLES[t].tableId).toMatch(/^tbl[A-Za-z0-9]{14}$/);
  });
});
