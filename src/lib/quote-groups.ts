import type { DraftQuote } from "./quote-pricing";

// Which owner quote each job goes on (Blain, 11 Dec 2026). By default every open job at a property
// goes on one quote ("main"), and it can't be issued while it leaves one out. A job with Airtable's
// "Quote separately" ticked gets its own quote ("wo:<Work Order ID>"), with its own number, so it
// never supersedes, or is superseded by, another job's quote.

export const MAIN_GROUP = "main";

export type GroupWorkOrder = { id: string; activity_type: string | null; pipeline_status?: string | null; quote_separately?: boolean | null };
export type QuoteGroup = { key: string; label: string; workOrders: GroupWorkOrder[] };

/** Past these, the owner has already accepted a quote for the job, so it needn't be on a new one. */
const SOLD = new Set(["Client Quote Accepted", "Works Scheduled", "Upgrade Complete", "Invoice Sent", "Invoice Paid"]);

export const groupOf = (w: GroupWorkOrder) => (w.quote_separately ? `wo:${w.id}` : MAIN_GROUP);

/** The property's quotes: all jobs together first (if any), then each job quoted separately. */
export function quoteGroups(workOrders: GroupWorkOrder[]): QuoteGroup[] {
  const main = workOrders.filter((w) => !w.quote_separately);
  const groups: QuoteGroup[] = main.length ? [{ key: MAIN_GROUP, label: workOrders.length > main.length ? "Other jobs together" : "All jobs", workOrders: main }] : [];
  for (const w of workOrders.filter((x) => x.quote_separately)) {
    groups.push({ key: groupOf(w), label: `${w.activity_type ?? "Upgrade"} (quoted separately)`, workOrders: [w] });
  }
  return groups;
}

/** Reasons the draft can't be issued: an open job in this group that's missing or unticked. */
export function missingJobs(draft: DraftQuote, group: QuoteGroup): string[] {
  const included = new Set(draft.sections.filter((s) => s.include).map((s) => s.workOrderId));
  return group.workOrders
    .filter((w) => !SOLD.has(w.pipeline_status ?? "") && !included.has(w.id))
    .map((w) => `${w.activity_type ?? "A job"} isn't on this quote. Tick it, or tick "Quote separately" on its Work Order in Airtable and sync to quote it on its own.`);
}
