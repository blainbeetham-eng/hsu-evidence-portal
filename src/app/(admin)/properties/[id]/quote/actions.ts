"use server";
import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "@/lib/dal";
import { formatDate, formatDateTime } from "@/lib/format";
import { defaultDraft, parseDraft, priceQuote, type DraftQuote, type QuoteSettings } from "@/lib/quote-pricing";
import { loadQuoteContext } from "./context";
import { buildQuotePdf, jobCode, quoteRef, type QuoteSnapshot } from "@/lib/quote-pdf";
import { MAIN_GROUP, groupInputs, jobOf, missingJobs, optionLetter, quoteGroups, type GroupWorkOrder, type QuoteGroup, type QuoteOption } from "@/lib/quote-groups";
import { TERMS_APPROVED, TERMS_REVIEWED, TERMS_VERSION, VEU_NOTE, quoteTerms } from "@/lib/quote-terms";
import type { ActionResult } from "../actions";

// Owner quote builder actions (stage 1, 30 Nov 2026). Admin's own session, so RLS applies.
// Issuing freezes the quote (the database refuses later changes) and stores a PDF. Nothing is
// sent to anyone in stage 1.

type Supabase = Awaited<ReturnType<typeof createClient>>;
const TZ = "Australia/Melbourne";

function belongs(draft: DraftQuote, workOrderIds: string[]) {
  return draft.sections.every((s) => workOrderIds.includes(s.workOrderId));
}

async function event(supabase: Supabase, quoteId: string, actor: string, name: string, detail = {}) {
  await supabase.from("quote_events").insert({ quote_id: quoteId, event: name, actor, detail });
  await supabase.from("audit_log").insert({ actor, action: `quote.${name}`, entity: "quotes", entity_id: quoteId, meta: detail });
}

/** This property's quote group, or null if the group doesn't exist (e.g. the tickbox changed since). */
function findGroup(ctx: { workOrders: GroupWorkOrder[]; options: QuoteOption[] }, groupKey: string): QuoteGroup | null {
  return quoteGroups(ctx.workOrders, ctx.options).find((g) => g.key === groupKey) ?? null;
}
const NO_GROUP = "That quote's jobs have changed (Quote separately, or a supplier quote's status, changed in Airtable). Reload the page.";

/** Save the group's draft (creating it, as a new version of the group's last quote if there is one). */
async function writeDraft(supabase: Supabase, actor: string, propertyId: string, groupKey: string, draft: DraftQuote): Promise<ActionResult> {
  const { data: existing } = await supabase.from("quotes").select("id").eq("property_id", propertyId).eq("quote_group", groupKey).eq("status", "draft").maybeSingle();
  if (existing) {
    const { error } = await supabase.from("quotes").update({ draft }).eq("id", existing.id);
    if (error) return { ok: false, message: error.message };
    return { ok: true, message: "Draft saved." };
  }
  const { data: last } = await supabase.from("quotes").select("number, version, status").eq("property_id", propertyId).eq("quote_group", groupKey)
    .order("number", { ascending: false }).order("version", { ascending: false }).limit(1).maybeSingle();
  // A new version of the group's last quote, unless that one was accepted (then it's a new quote).
  const next = last && last.status !== "accepted" ? { number: last.number, version: last.version + 1 } : {};
  const { data: row, error } = await supabase.from("quotes").insert({ property_id: propertyId, quote_group: groupKey, draft, created_by: actor, ...next }).select("id").single();
  if (error) return { ok: false, message: error.message };
  await event(supabase, row.id, actor, "draft_created", { group: groupKey });
  return { ok: true, message: "Draft saved." };
}

export async function saveQuoteDraft(propertyId: string, groupKey: string, input: unknown): Promise<ActionResult> {
  const viewer = await requireAdmin();
  const supabase = await createClient();
  const ctx = await loadQuoteContext(supabase, propertyId);
  if (!ctx) return { ok: false, message: "Property not found." };
  const group = findGroup(ctx, groupKey);
  if (!group) return { ok: false, message: NO_GROUP };
  const draft = parseDraft(input);
  if (!belongs(draft, group.workOrders.map((w) => w.id))) return { ok: false, message: "That draft has an upgrade that isn't on this quote." };
  const r = await writeDraft(supabase, viewer.userId, propertyId, groupKey, draft);
  revalidatePath(`/properties/${propertyId}/quote`);
  return r;
}

export async function resetQuoteDraft(propertyId: string, groupKey: string): Promise<ActionResult> {
  const viewer = await requireAdmin();
  const supabase = await createClient();
  const ctx = await loadQuoteContext(supabase, propertyId);
  if (!ctx?.settings) return { ok: false, message: "Property or quote settings not found." };
  const group = findGroup(ctx, groupKey);
  if (!group) return { ok: false, message: NO_GROUP };
  const draft = defaultDraft(ctx.settings, group.workOrders, ctx.items, groupInputs(group, ctx.prices, ctx.descriptions).descriptions);
  const r = await writeDraft(supabase, viewer.userId, propertyId, groupKey, draft);
  revalidatePath(`/properties/${propertyId}/quote`);
  return r.ok ? { ok: true, message: "Draft rebuilt from the quote visit and Airtable." } : r;
}

function melbourneDatePlus(days: number): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const [y, m, d] = today.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

type Ctx = NonNullable<Awaited<ReturnType<typeof loadQuoteContext>>>;

function makeSnapshot(ctx: Ctx, settings: QuoteSettings, settingsId: number, number: number, version: number, ref: string, letter: string | null, priced: ReturnType<typeof priceQuote>, issuedAt: string, validUntil: string): QuoteSnapshot {
  const hasRebate = priced.rebatesCents > 0;
  return {
    number, version, ref, optionLetter: letter,
    issuedAt, issuedOn: formatDateTime(issuedAt), validUntil, validUntilText: formatDate(validUntil),
    property: { address: ctx.property.address, agency: ctx.agencyName },
    owner: ctx.owner,
    priced,
    termsVersion: TERMS_VERSION,
    termsReviewed: TERMS_REVIEWED,
    termsApproved: TERMS_APPROVED,
    terms: quoteTerms({ validityDays: settings.validityDays, depositCents: priced.depositCents, depositDays: settings.depositDays, agency: ctx.agencyName, hasRebate }),
    veuNote: hasRebate ? VEU_NOTE : null,
    settingsId,
  };
}

/** The PDF the owner would get, from the builder's current (unsaved) state. Saves nothing. */
export async function previewQuotePdf(propertyId: string, groupKey: string, input: unknown): Promise<ActionResult & { pdfBase64?: string }> {
  await requireAdmin();
  const supabase = await createClient();
  const ctx = await loadQuoteContext(supabase, propertyId);
  if (!ctx?.settings || !ctx.settingsId) return { ok: false, message: "Property or quote settings not found." };
  const group = findGroup(ctx, groupKey);
  if (!group) return { ok: false, message: NO_GROUP };
  const draft = parseDraft(input);
  if (!belongs(draft, group.workOrders.map((w) => w.id))) return { ok: false, message: "That draft has an upgrade that isn't on this quote." };
  const priced = priceQuote(draft, ctx.settings, groupInputs(group, ctx.prices, ctx.descriptions).prices);
  const problems = [...priced.problems, ...missingJobs(draft, group)];
  const code = await codeFor(supabase, propertyId, group);
  const now = new Date().toISOString();
  const snapshot = makeSnapshot(ctx, ctx.settings, ctx.settingsId, 0, 1, `${quoteRef(ctx.property.address, now, 1, code.code)} PREVIEW`, code.letter, priced, now, melbourneDatePlus(ctx.settings.validityDays));
  const pdf = await buildQuotePdf(snapshot);
  return { ok: true, message: problems.length ? "Preview opened. It can't be issued until the problems listed are fixed." : "Preview opened in a new tab. Nothing saved.", pdfBase64: Buffer.from(pdf).toString("base64") };
}

/** A separately quoted job's code for the quote number (HC, INS…, or HC-A for an option); none for the main quote. */
async function codeFor(supabase: Supabase, propertyId: string, group: QuoteGroup): Promise<{ code: string | null; letter: string | null }> {
  if (group.key === MAIN_GROUP) return { code: null, letter: null };
  const job = jobCode(group.workOrders[0]?.activity_type ?? null);
  if (!group.option) return { code: job, letter: null };
  const { data, error } = await supabase.from("quotes").select("quote_group, snapshot").eq("property_id", propertyId).neq("status", "draft");
  if (error) throw new Error(`Couldn't read this job's quotes: ${error.message}`);
  const letter = optionLetter(group.key, (data ?? []).map((q) => ({
    quote_group: q.quote_group as string, letter: (q.snapshot as QuoteSnapshot | null)?.optionLetter ?? null,
  })));
  return { code: `${job}-${letter}`, letter };
}

export async function issueQuote(propertyId: string, groupKey: string, input: unknown): Promise<ActionResult> {
  const viewer = await requireAdmin();
  const supabase = await createClient();
  const save = await saveQuoteDraft(propertyId, groupKey, input);
  if (!save.ok) return save;
  const ctx = await loadQuoteContext(supabase, propertyId);
  if (!ctx?.settings || !ctx.settingsId) return { ok: false, message: "Property or quote settings not found." };
  const group = findGroup(ctx, groupKey);
  if (!group) return { ok: false, message: NO_GROUP };
  const { data: q } = await supabase.from("quotes").select("id, number, version, draft").eq("property_id", propertyId).eq("quote_group", groupKey).eq("status", "draft").maybeSingle();
  if (!q) return { ok: false, message: "No draft to issue." };

  const draft = parseDraft(q.draft);
  const priced = priceQuote(draft, ctx.settings, groupInputs(group, ctx.prices, ctx.descriptions).prices);
  const problems = [...priced.problems, ...missingJobs(draft, group)];
  if (problems.length) return { ok: false, message: `Not issued. Fix first: ${problems.join(" ")}` };

  const code = await codeFor(supabase, propertyId, group);
  const issuedAt = new Date().toISOString();
  const validUntil = melbourneDatePlus(ctx.settings.validityDays);
  // The number's date is when version 1 was issued, so every version of a quote shares it.
  const { data: first } = q.version > 1
    ? await supabase.from("quotes").select("issued_at, created_at").eq("number", q.number).eq("version", 1).maybeSingle()
    : { data: null };
  const ref = quoteRef(ctx.property.address, first?.issued_at ?? first?.created_at ?? issuedAt, q.version, code.code);
  const snapshot = makeSnapshot(ctx, ctx.settings, ctx.settingsId, q.number, q.version, ref, code.letter, priced, issuedAt, validUntil);

  const pdf = await buildQuotePdf(snapshot);
  const path = `quotes/${propertyId}/${snapshot.ref.replace(/\s+/g, "-")}-${Date.now()}.pdf`;
  const { error: upErr } = await supabase.storage.from("evidence").upload(path, pdf, { contentType: "application/pdf", upsert: false });
  if (upErr) return { ok: false, message: `Couldn't store the PDF: ${upErr.message}` };

  // Only the newest version of a quote is live.
  const { data: older } = await supabase.from("quotes").select("id").eq("number", q.number).eq("status", "issued");
  for (const o of older ?? []) {
    await supabase.from("quotes").update({ status: "superseded", closed_at: issuedAt }).eq("id", o.id);
    await event(supabase, o.id, viewer.userId, "superseded", { by: q.id });
  }
  const { error } = await supabase.from("quotes").update({
    status: "issued", snapshot, settings_id: ctx.settingsId, valid_until: validUntil, pdf_path: path, issued_at: issuedAt, issued_by: viewer.userId,
  }).eq("id", q.id);
  if (error) return { ok: false, message: error.message };
  await event(supabase, q.id, viewer.userId, "issued", { ref: snapshot.ref, totalCents: priced.totalCents, sha256: createHash("sha256").update(pdf).digest("hex") });
  revalidatePath(`/properties/${propertyId}/quote`);
  revalidatePath(`/properties/${propertyId}`);
  return { ok: true, message: `${snapshot.ref} issued and frozen. The PDF is below. Nothing has been sent.` };
}

export async function withdrawQuote(propertyId: string, quoteId: string): Promise<ActionResult> {
  const viewer = await requireAdmin();
  const supabase = await createClient();
  const { data: q } = await supabase.from("quotes").select("id, property_id, status").eq("id", quoteId).maybeSingle();
  if (!q || q.property_id !== propertyId) return { ok: false, message: "Quote not found." };
  if (q.status !== "issued") return { ok: false, message: "Only an issued quote can be withdrawn." };
  const { error } = await supabase.from("quotes").update({ status: "withdrawn", closed_at: new Date().toISOString() }).eq("id", quoteId);
  if (error) return { ok: false, message: error.message };
  await event(supabase, quoteId, viewer.userId, "withdrawn");
  revalidatePath(`/properties/${propertyId}/quote`);
  return { ok: true, message: "Quote withdrawn." };
}

/**
 * The owner accepted this quote (Blain records it; nothing is written to Airtable or sent). Any other
 * quote still open for the same job is closed, so only one option can ever be accepted.
 */
export async function acceptQuote(propertyId: string, quoteId: string): Promise<ActionResult> {
  const viewer = await requireAdmin();
  const supabase = await createClient();
  const { data: q } = await supabase.from("quotes").select("id, property_id, status, quote_group, snapshot").eq("id", quoteId).maybeSingle();
  if (!q || q.property_id !== propertyId) return { ok: false, message: "Quote not found." };
  if (q.status !== "issued") return { ok: false, message: "Only an issued quote can be accepted." };
  const at = new Date().toISOString();
  const { data: done, error } = await supabase.from("quotes").update({ status: "accepted", closed_at: at }).eq("id", quoteId).eq("status", "issued").select("id");
  if (error || !done?.length) return { ok: false, message: error?.message ?? "This quote has changed. Reload the page." };
  await event(supabase, quoteId, viewer.userId, "accepted");

  const job = jobOf(q.quote_group as string);
  let closed = 0;
  const failed: string[] = [];
  if (job) {
    const { data: open, error: openErr } = await supabase.from("quotes").select("id, quote_group, snapshot").eq("property_id", propertyId).eq("status", "issued");
    if (openErr) failed.push("the job's other quotes");
    for (const o of (open ?? []).filter((x) => jobOf(x.quote_group as string) === job)) {
      const { error: e } = await supabase.from("quotes").update({ status: "withdrawn", closed_at: at }).eq("id", o.id);
      if (e) { failed.push((o.snapshot as QuoteSnapshot).ref); continue; }
      closed++;
      await event(supabase, o.id, viewer.userId, "withdrawn", { reason: "another option was accepted", accepted: quoteId });
    }
  }
  revalidatePath(`/properties/${propertyId}/quote`);
  if (failed.length) return { ok: false, message: `Accepted, but couldn't close ${failed.join(", ")}. Withdraw it by hand.` };
  return { ok: true, message: `${(q.snapshot as QuoteSnapshot).ref} accepted.${closed ? ` ${closed} other quote${closed === 1 ? "" : "s"} for this job closed.` : ""} Now update Airtable.` };
}

/**
 * A link to an issued quote's PDF for the owner (Blain, 8 Dec 2026). It's a signed Storage URL that
 * works without logging in until the quote's validity ends; it can't be cancelled early, so
 * withdrawing a quote doesn't stop a link already sent. The owner page with cancellable links is stage 3.
 */
export async function quoteLink(propertyId: string, quoteId: string): Promise<ActionResult & { url?: string }> {
  const viewer = await requireAdmin();
  const supabase = await createClient();
  const { data: q } = await supabase.from("quotes").select("id, property_id, status, pdf_path, valid_until").eq("id", quoteId).maybeSingle();
  if (!q || q.property_id !== propertyId || !q.pdf_path) return { ok: false, message: "Quote not found." };
  if (q.status !== "issued") return { ok: false, message: "Only an issued quote can be linked." };
  // Until the end of the last valid day in Melbourne (about 1 pm UTC).
  const [y, m, d] = (q.valid_until as string).split("-").map(Number);
  const seconds = Math.floor((Date.UTC(y, m - 1, d, 13) - Date.now()) / 1000);
  if (seconds < 3600) return { ok: false, message: "This quote has expired. Issue a new version." };
  const { data, error } = await supabase.storage.from("evidence").createSignedUrl(q.pdf_path as string, seconds);
  if (error || !data) return { ok: false, message: `Couldn't make the link: ${error?.message ?? "unknown error"}` };
  await event(supabase, q.id, viewer.userId, "link_created", { expiresInSeconds: seconds });
  return { ok: true, message: `Link copied. It opens the PDF until ${formatDate(q.valid_until as string)}, and can't be cancelled before then.`, url: data.signedUrl };
}
