import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "@/lib/dal";
import { formatDateTime } from "@/lib/format";
import type { QuoteSettings } from "@/lib/quote-pricing";
import { SettingsForm } from "./settings-form";

export const metadata = { title: "Quote settings — HomeStar Evidence Portal" };

export default async function QuoteSettingsPage() {
  await requireAdmin();
  const supabase = await createClient();
  const { data } = await supabase.from("quote_settings").select("id, settings, created_at").order("id", { ascending: false }).limit(1).maybeSingle();
  return (
    <>
      <h1>Quote settings</h1>
      <p className="muted small">
        Your rate card for draughtproofing and showerheads, all ex GST. Insulation and heating/cooling prices come from Airtable.
        Each save is kept as a new version{data ? ` (current: version ${data.id}, ${formatDateTime(data.created_at)})` : ""}; an issued quote keeps the version it used.
      </p>
      {data ? <SettingsForm initial={data.settings as QuoteSettings} /> : <p className="error">No settings found.</p>}
    </>
  );
}
