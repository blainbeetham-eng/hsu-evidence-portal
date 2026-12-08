"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "@/lib/dal";
import { GAS_CHECK_DEFAULT_CENTS, SHOWERHEAD_MARGIN_DEFAULT_PCT, type QuoteSettings } from "@/lib/quote-pricing";

export type SettingsResult = { ok: boolean; message: string };

const n = (v: unknown, min = 0, max = 1e7) => {
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) && x >= min && x <= max ? x : null;
};
const t = (v: unknown, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Quote settings from the form. Every number must be present and sensible, or nothing is saved. */
function parseSettings(input: unknown): QuoteSettings | string {
  const o = (input ?? {}) as Record<string, Record<string, unknown> & unknown>;
  const h = (o.hours ?? {}) as Record<string, unknown>;
  const vs = (o.vseal ?? {}) as Record<string, unknown>;
  const ot = (o.other ?? {}) as Record<string, unknown>;
  const fu = (o.fulaseal ?? {}) as Record<string, unknown>;
  const ap = (o.accreditedPersons ?? {}) as Record<string, Record<string, unknown>>;
  const s = {
    crewLabel: t(o.crewLabel) || "Crew",
    crewRateCents: n(o.crewRateCents, 1),
    hours: { base: n(h.base, 0.5, 24), oneOver: n(h.oneOver, 0.5, 24), bothOver: n(h.bothOver, 0.5, 24), doorsOver: n(h.doorsOver, 0, 100), windowsOver: n(h.windowsOver, 0, 100) },
    vseal: { label: t(vs.label) || "V-seal", rollMetres: n(vs.rollMetres, 0.1), rollCents: n(vs.rollCents, 0) },
    other: { label: t(ot.label) || "Other sealer", rollMetres: n(ot.rollMetres, 0.1), rollCents: n(ot.rollCents, 0) },
    fulaseal: { label: t(fu.label) || "Fulaseal", ventsPerTube: n(fu.ventsPerTube, 1, 100), tubeCents: n(fu.tubeCents, 0) },
    sweepCents: n(o.sweepCents, 0),
    materialsMarkupPct: n(o.materialsMarkupPct, 0, 500),
    draughtMarginPct: n(o.draughtMarginPct, 0, 500),
    showerheadCents: n(o.showerheadCents, 0),
    showerheadMarginPct: n(o.showerheadMarginPct ?? SHOWERHEAD_MARGIN_DEFAULT_PCT, 0, 500),
    gasCheckCents: n(o.gasCheckCents ?? GAS_CHECK_DEFAULT_CENTS, 0),
    validityDays: n(o.validityDays, 1, 365),
    depositDays: n(o.depositDays, 1, 90),
    accreditedPersons: {
      heating_cooling: { name: t(ap.heating_cooling?.name), abn: t(ap.heating_cooling?.abn, 20) },
      insulation: { name: t(ap.insulation?.name), abn: t(ap.insulation?.abn, 20) },
    },
  };
  const missing = JSON.stringify(s).includes("null");
  return missing ? "Every number must be filled in with a sensible value." : (s as QuoteSettings);
}

export async function saveQuoteSettings(input: unknown): Promise<SettingsResult> {
  const viewer = await requireAdmin();
  const parsed = parseSettings(input);
  if (typeof parsed === "string") return { ok: false, message: parsed };
  const supabase = await createClient();
  const { data, error } = await supabase.from("quote_settings").insert({ settings: parsed, created_by: viewer.userId }).select("id").single();
  if (error) return { ok: false, message: error.message };
  await supabase.from("audit_log").insert({ actor: viewer.userId, action: "quote_settings.save", entity: "quote_settings", entity_id: String(data.id) });
  revalidatePath("/quotes/settings");
  return { ok: true, message: "Saved. New drafts and issues use these from now on; issued quotes keep the rates they were issued with." };
}
