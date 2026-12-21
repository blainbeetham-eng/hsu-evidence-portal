import { isSupplierJob, money, type DraftQuote, type SupplierPrice } from "./quote-pricing";

// Which owner quote each job goes on (Blain, 11 Dec 2026). By default every open job at a property
// goes on one quote ("main"), and it can't be issued while it leaves one out. A job with Airtable's
// "Quote separately" ticked gets its own quote ("wo:<Work Order ID>"), with its own number, so it
// never supersedes, or is superseded by, another job's quote.
//
// Options (Blain, 22 Dec 2026): when a separately quoted job has supplier quotes in Airtable, each one is
// its own owner quote ("wo:<Work Order ID>:<Supplier quote ID>"), numbered -A, -B… in the order they're
// first issued. They stay open together until the owner accepts one, which closes the others.

export const MAIN_GROUP = "main";

export type GroupWorkOrder = { id: string; activity_type: string | null; pipeline_status?: string | null; quote_separately?: boolean | null };
/** One supplier quote's owner-facing figures. */
export type QuoteOption = {
  id: string; workOrderId: string; quoteNo: string | null; status: string | null;
  clientPriceIncGst: number | null; veuDiscountIncGst: number | null; description: string | null;
};
export type QuoteGroup = { key: string; label: string; workOrders: GroupWorkOrder[]; option?: QuoteOption };

/** Past these, the owner has already accepted a quote for the job, so it needn't be on a new one. */
const SOLD = new Set(["Client Quote Accepted", "Works Scheduled", "Upgrade Complete", "Invoice Sent", "Invoice Paid"]);

export const groupOf = (w: GroupWorkOrder) => (w.quote_separately ? `wo:${w.id}` : MAIN_GROUP);

/** Supplier quotes that can go to the owner: received (or accepted) and priced. */
const OFFERABLE = new Set(["Submitted", "Accepted"]);
export function offerableOptions(w: GroupWorkOrder, options: QuoteOption[]): QuoteOption[] {
  if (!w.quote_separately || !isSupplierJob(w.activity_type)) return [];
  return options
    .filter((o) => o.workOrderId === w.id && OFFERABLE.has(o.status ?? "") && (o.clientPriceIncGst ?? 0) > 0)
    .sort((a, b) => (a.quoteNo ?? "~").localeCompare(b.quoteNo ?? "~", "en", { numeric: true }) || a.id.localeCompare(b.id));
}

/** The property's quotes: all jobs together first (if any), then each job quoted separately (one per option). */
export function quoteGroups(workOrders: GroupWorkOrder[], options: QuoteOption[] = []): QuoteGroup[] {
  const main = workOrders.filter((w) => !w.quote_separately);
  const groups: QuoteGroup[] = main.length ? [{ key: MAIN_GROUP, label: workOrders.length > main.length ? "Other jobs together" : "All jobs", workOrders: main }] : [];
  for (const w of workOrders.filter((x) => x.quote_separately)) {
    const offers = offerableOptions(w, options);
    for (const o of offers) {
      groups.push({
        key: `${groupOf(w)}:${o.id}`,
        label: `${w.activity_type ?? "Upgrade"}, supplier quote ${o.quoteNo ?? "(no number)"}: ${money(Math.round(o.clientPriceIncGst! * 100))}`,
        workOrders: [w], option: o,
      });
    }
    if (offers.length) continue;
    groups.push({ key: groupOf(w), label: `${w.activity_type ?? "Upgrade"} (quoted separately)`, workOrders: [w] });
  }
  return groups;
}

/** Prices and wording for a group: an option uses its own supplier quote's, not the Accepted one's. */
export function groupInputs(
  group: QuoteGroup, prices: Record<string, SupplierPrice>, descriptions: Record<string, string | null>,
): { prices: Record<string, SupplierPrice>; descriptions: Record<string, string | null> } {
  const o = group.option;
  if (!o) return { prices, descriptions };
  return {
    prices: { ...prices, [o.workOrderId]: { clientPriceIncGst: o.clientPriceIncGst, veuDiscountIncGst: o.veuDiscountIncGst, note: null } },
    descriptions: { ...descriptions, [o.workOrderId]: o.description },
  };
}

/** The Work Order a separate quote's group is for, or null for the main quote. */
export const jobOf = (groupKey: string): string | null => groupKey.split(":")[1] ?? null;

/**
 * An option's letter. Kept across its versions; a new option takes the next letter not yet used on
 * this job, including by withdrawn quotes, so a number an owner has seen never means something else.
 */
export function optionLetter(groupKey: string, issued: { quote_group: string; letter: string | null }[]): string {
  const own = issued.find((q) => q.quote_group === groupKey && q.letter);
  if (own) return own.letter!;
  const used = new Set(issued.filter((q) => jobOf(q.quote_group) === jobOf(groupKey)).map((q) => q.letter));
  for (let n = 0; n < 26; n++) {
    const l = String.fromCharCode(65 + n);
    if (!used.has(l)) return l;
  }
  throw new Error("More than 26 options for one job.");
}

/** Reasons the draft can't be issued: an open job in this group that's missing or unticked. */
export function missingJobs(draft: DraftQuote, group: QuoteGroup): string[] {
  const included = new Set(draft.sections.filter((s) => s.include).map((s) => s.workOrderId));
  return group.workOrders
    .filter((w) => !SOLD.has(w.pipeline_status ?? "") && !included.has(w.id))
    .map((w) => `${w.activity_type ?? "A job"} isn't on this quote. Tick it, or tick "Quote separately" on its Work Order in Airtable and sync to quote it on its own.`);
}
