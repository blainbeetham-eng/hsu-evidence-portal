// Airtable record -> portal row. Pure functions, so they can be tested without
// a network or database.
import { QUOTE_TABLES, TABLES } from "./allowlist";
import type { AirtableRecord } from "./fetch";

const Q = QUOTE_TABLES.workOrderPrices.fields;

/** Lookup fields come back as arrays; a plain number is accepted too. */
function numbers(v: unknown): number[] {
  const arr = Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];
  return arr.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
}

/**
 * Owner-quote figures for one Work Order (admin-only table). Client Price and VEU discount are
 * lookups of the Accepted supplier quote, so normally one value each; with more than one
 * Accepted quote both are left empty and a note says why, so nothing is quoted from a guess.
 */
export function mapWorkOrderPrices(r: AirtableRecord, syncedAt: string) {
  const prices = numbers(r.fields[Q.clientPriceIncGst]);
  const veu = numbers(r.fields[Q.veuDiscountIncGst]);
  const clash = prices.length > 1;
  return {
    id: r.id,
    client_price_inc_gst: !clash && prices.length === 1 ? prices[0] : null,
    veu_discount_inc_gst: !clash && veu.length === 1 && veu[0] > 0 ? veu[0] : null,
    quote_description: text(r.fields[Q.quoteDescription]),
    quote_separately: r.fields[Q.quoteSeparately] === true,
    price_note: clash ? `${prices.length} accepted supplier quotes in Airtable` : null,
    synced_at: syncedAt,
    removed_at: null,
  };
}

const O = QUOTE_TABLES.quoteOptions.fields;

/** One supplier quote's owner-facing figures (admin-only table). Never the supplier's price or margin. */
export function mapQuoteOption(r: AirtableRecord, syncedAt: string) {
  const veu = numbers(r.fields[O.veuDiscountIncGst])[0] ?? 0;
  return {
    id: r.id,
    work_order_id: links(r.fields[O.workOrder])[0] ?? null,
    quote_no: text(r.fields[O.quoteNo]),
    status: text(r.fields[O.status]),
    client_price_inc_gst: numbers(r.fields[O.clientPriceIncGst])[0] ?? null,
    veu_discount_inc_gst: veu > 0 ? veu : null,
    description: text(r.fields[O.ownerWording]),
    synced_at: syncedAt,
    removed_at: null,
  };
}

const F = {
  agencies: TABLES.agencies.fields,
  suppliers: TABLES.suppliers.fields,
  contacts: TABLES.contacts.fields,
  properties: TABLES.properties.fields,
  workOrders: TABLES.workOrders.fields,
};

function text(v: unknown): string | null {
  if (typeof v === "string") return v.trim() || null;
  return null;
}

function links(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function date(v: unknown): string | null {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

export function mapAgency(r: AirtableRecord, syncedAt: string) {
  return { id: r.id, name: text(r.fields[F.agencies.name]) ?? "(unnamed agency)", synced_at: syncedAt, removed_at: null };
}

export function mapSupplier(r: AirtableRecord, syncedAt: string) {
  return {
    id: r.id,
    name: text(r.fields[F.suppliers.name]) ?? "(unnamed supplier)",
    email: text(r.fields[F.suppliers.email]),
    synced_at: syncedAt,
    removed_at: null,
  };
}

export function mapContact(r: AirtableRecord, syncedAt: string) {
  return {
    id: r.id,
    name: text(r.fields[F.contacts.name]),
    email: text(r.fields[F.contacts.email])?.toLowerCase() ?? null,
    role: text(r.fields[F.contacts.role]),
    consent_status: text(r.fields[F.contacts.consentStatus]),
    agency_ids: links(r.fields[F.contacts.agency]),
    synced_at: syncedAt,
    removed_at: null,
  };
}

export function mapProperty(r: AirtableRecord, syncedAt: string) {
  return {
    id: r.id,
    address: text(r.fields[F.properties.address]) ?? "(no address)",
    property_type: text(r.fields[F.properties.propertyType]),
    agency_id: links(r.fields[F.properties.agency])[0] ?? null,
    current_landlord_ids: links(r.fields[F.properties.currentLandlord]),
    lease_renewal_date: date(r.fields[F.properties.leaseRenewalDate]),
    synced_at: syncedAt,
    removed_at: null,
  };
}

export function mapWorkOrder(r: AirtableRecord, syncedAt: string) {
  return {
    id: r.id,
    property_id: links(r.fields[F.workOrders.property])[0] ?? null,
    activity_type: text(r.fields[F.workOrders.activityType]),
    pipeline_status: text(r.fields[F.workOrders.pipelineStatus]),
    source_order_ref: text(r.fields[F.workOrders.sourceOrderRef]),
    landlord_ids: links(r.fields[F.workOrders.landlord]),
    supplier_ids: links(r.fields[F.workOrders.supplier]),
    ai_job_summary: text(r.fields[F.workOrders.aiJobSummary]),
    is_test: r.fields[F.workOrders.testData] === true,
    drive_folder_url: text(r.fields[F.workOrders.driveFolderLink]),
    synced_at: syncedAt,
    removed_at: null,
  };
}
