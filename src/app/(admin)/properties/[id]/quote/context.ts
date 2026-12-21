import "server-only";
import type { createClient } from "@/lib/supabase/server";
import type { QuoteSettings, SupplierPrice } from "@/lib/quote-pricing";
import type { QuoteOption } from "@/lib/quote-groups";

// Everything the quote builder needs for one property, read with the admin's own session (RLS).

type Supabase = Awaited<ReturnType<typeof createClient>>;

export async function loadQuoteContext(supabase: Supabase, propertyId: string) {
  const { data: p } = await supabase.from("properties").select("id, address, agency_id, current_landlord_ids").eq("id", propertyId).maybeSingle();
  if (!p) return null;
  const [{ data: wos }, { data: settingsRow }, { data: agency }] = await Promise.all([
    supabase.from("work_orders").select("id, activity_type, pipeline_status, removed_at").eq("property_id", propertyId).is("removed_at", null).order("activity_type"),
    supabase.from("quote_settings").select("id, settings").order("id", { ascending: false }).limit(1).maybeSingle(),
    p.agency_id ? supabase.from("agencies").select("name").eq("id", p.agency_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const rawWorkOrders = wos ?? [];
  const ids = rawWorkOrders.map((w) => w.id);
  const [{ data: priceRows }, { data: itemRows }, { data: owner }, { data: optionRows }] = await Promise.all([
    ids.length ? supabase.from("work_order_prices").select("*").in("id", ids) : Promise.resolve({ data: [] }),
    ids.length ? supabase.from("job_items").select("id, work_order_id, kind, label, details, removed_at").in("work_order_id", ids).is("removed_at", null).order("created_at") : Promise.resolve({ data: [] }),
    p.current_landlord_ids[0] ? supabase.from("contacts").select("name, email").eq("id", p.current_landlord_ids[0]).maybeSingle() : Promise.resolve({ data: null }),
    ids.length ? supabase.from("supplier_quote_options").select("*").in("work_order_id", ids).is("removed_at", null) : Promise.resolve({ data: [] }),
  ]);
  const options: QuoteOption[] = (optionRows ?? []).map((o) => ({
    id: o.id, workOrderId: o.work_order_id, quoteNo: o.quote_no, status: o.status, description: o.description,
    clientPriceIncGst: o.client_price_inc_gst === null ? null : Number(o.client_price_inc_gst),
    veuDiscountIncGst: o.veu_discount_inc_gst === null ? null : Number(o.veu_discount_inc_gst),
  }));
  const prices: Record<string, SupplierPrice> = {};
  const descriptions: Record<string, string | null> = {};
  for (const r of priceRows ?? []) {
    prices[r.id] = {
      clientPriceIncGst: r.client_price_inc_gst === null ? null : Number(r.client_price_inc_gst),
      veuDiscountIncGst: r.veu_discount_inc_gst === null ? null : Number(r.veu_discount_inc_gst),
      note: r.price_note,
    };
    descriptions[r.id] = r.quote_description;
  }
  const separate = new Set((priceRows ?? []).filter((r) => r.quote_separately === true).map((r) => r.id as string));
  const workOrders = rawWorkOrders.map((w) => ({
    id: w.id as string, activity_type: w.activity_type as string | null, pipeline_status: w.pipeline_status as string | null, quote_separately: separate.has(w.id),
  }));
  const items = (itemRows ?? []).map((i) => ({ work_order_id: i.work_order_id as string, item: { id: i.id as string, kind: i.kind as string, label: i.label as string, details: (i.details ?? {}) as Record<string, string> } }));
  return {
    property: p,
    agencyName: (agency?.name as string | undefined) ?? null,
    owner: owner ? { name: owner.name as string | null, email: owner.email as string | null } : null,
    workOrders,
    options,
    items,
    prices,
    descriptions,
    settingsId: settingsRow?.id as number | undefined,
    settings: settingsRow?.settings as QuoteSettings | undefined,
  };
}
