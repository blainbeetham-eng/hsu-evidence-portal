import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "@/lib/dal";
import { formatDate, formatDateTime } from "@/lib/format";
import { defaultDraft, fillFromVisit, money, parseDraft } from "@/lib/quote-pricing";
import { qty, quoteValues } from "@/lib/quote-visit";
import { TERMS_APPROVED, TERMS_REVIEWED } from "@/lib/quote-terms";
import type { QuoteSnapshot } from "@/lib/quote-pdf";
import { syncNow } from "../../../actions";
import { SyncButton } from "../../../sync-button";
import { loadQuoteContext } from "./context";
import { groupInputs, jobOf, quoteGroups } from "@/lib/quote-groups";
import { AcceptButton, CopyLinkButton, QuoteBuilder, WithdrawButton } from "./builder";

export const metadata = { title: "Quote — HomeStar Evidence Portal" };

// Owner quote builder (stage 1, 30 Nov 2026). Admin only; nothing here is sent to anyone.

const STATUS_TAG: Record<string, string> = { issued: "", accepted: "", withdrawn: "bad", superseded: "warn" };

export default async function QuotePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ group?: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const { group: groupParam } = await searchParams;
  const supabase = await createClient();
  const ctx = await loadQuoteContext(supabase, id);
  if (!ctx) notFound();

  // One quote for all jobs, plus one per job with "Quote separately" ticked in Airtable (11 Dec 2026).
  const groups = quoteGroups(ctx.workOrders, ctx.options);
  // Each supplier quote on a separately quoted job is its own option (22 Dec 2026).
  const group = groups.find((g) => g.key === groupParam) ?? groups[0] ?? null;
  const groupLabel = new Map(groups.map((g) => [g.key, g.label]));

  const { data: quoteRows } = await supabase.from("quotes")
    .select("id, number, version, status, quote_group, draft, snapshot, valid_until, pdf_path, issued_at, updated_at")
    .eq("property_id", id).order("number", { ascending: false }).order("version", { ascending: false });
  const quotes = quoteRows ?? [];
  const inGroup = quotes.filter((q) => q.quote_group === group?.key);
  const draftRow = inGroup.find((q) => q.status === "draft");
  const issued = quotes.filter((q) => q.status !== "draft");
  // With no draft, start from the group's latest issued quote (a revision), not the defaults: otherwise the
  // builder's totals look like a different quote from the PDF you just issued (Blain, 10 Dec 2026).
  const base = !draftRow ? inGroup.find((q) => q.status !== "draft" && q.draft) : undefined;
  const inputs = group ? groupInputs(group, ctx.prices, ctx.descriptions) : null;
  const job = group ? jobOf(group.key) : null;
  const acceptedRef = job ? (quotes.find((q) => q.status === "accepted" && jobOf(q.quote_group as string) === job)?.snapshot as { ref?: string } | null | undefined)?.ref : null;
  const baseRef = (base?.snapshot as { ref?: string } | null)?.ref ?? null;

  const paths = issued.flatMap((q) => (q.pdf_path ? [q.pdf_path as string] : []));
  const { data: signed } = paths.length ? await supabase.storage.from("evidence").createSignedUrls(paths, 600) : { data: [] };
  const pdfUrl = new Map((signed ?? []).flatMap((s) => (s.path && s.signedUrl ? [[s.path, s.signedUrl] as [string, string]] : [])));

  // Doors and windows needing sealing, for the hours rule hint.
  const openings: Record<string, { doors: number; windows: number }> = {};
  for (const { work_order_id, item } of ctx.items) {
    const v = quoteValues(item.details);
    if ((item.kind !== "door" && item.kind !== "window") || !v.needs || v.needs === "Nothing needed") continue;
    const o = (openings[work_order_id] ??= { doors: 0, windows: 0 });
    if (item.kind === "door") o.doors += qty(v); else o.windows += qty(v);
  }

  const { data: lastSync } = await supabase.from("sync_runs").select("finished_at, status").order("id", { ascending: false }).limit(1).maybeSingle();

  return (
    <>
      <p className="small"><Link href={`/properties/${id}`}>← {ctx.property.address}</Link></p>
      <h1>Quote</h1>
      <div className="banner warn small">
        Admin only. Issuing freezes the quote and makes a PDF; it doesn&rsquo;t send anything to anyone.
        {!TERMS_REVIEWED && (TERMS_APPROVED
          ? " The terms aren’t legally reviewed yet: check them yourself before sending a quote with a VEU rebate."
          : " The terms are a draft until the lawyer has reviewed them, and every PDF says so.")}
      </div>

      {!ctx.settings ? (
        <p className="error">No quote settings found. <Link href="/quotes/settings">Set the rate card</Link>.</p>
      ) : (
        <>
          <dl className="facts small">
            <dt>Owner</dt><dd>{ctx.owner?.name ?? "—"} {ctx.owner?.email && <span className="muted">({ctx.owner.email})</span>}{!ctx.owner && <span className="muted"> No Current Landlord in Airtable.</span>}</dd>
            <dt>Agency</dt><dd>{ctx.agencyName ?? "—"}</dd>
            <dt>Airtable prices</dt>
            <dd>
              Last synced {formatDateTime(lastSync?.finished_at)}{lastSync?.status === "failed" && <span className="error"> (failed)</span>}.{" "}
              <span className="muted">Insulation and heating/cooling come from the supplier quotes in Airtable: the accepted one, or one option per Submitted or Accepted quote when the job is quoted separately. Change them there, then sync.</span>
            </dd>
            <dt>Rate card</dt><dd><Link href="/quotes/settings">Quote settings</Link></dd>
          </dl>
          <form action={syncNow} className="stack"><SyncButton /></form>

          {groups.length > 1 && (
            <nav className="row small" aria-label="Quotes for this property">
              {groups.map((g) => g.key === group?.key
                ? <strong key={g.key}>{g.label}</strong>
                : <Link key={g.key} href={`/properties/${id}/quote?group=${encodeURIComponent(g.key)}`}>{g.label}</Link>)}
            </nav>
          )}
          {group?.option && (
            <p className="muted small">Each supplier quote for this job is its own option, with its own number. Options stay open together until you click Owner accepted on one, which closes the others.</p>
          )}
          {acceptedRef && <p className="banner warn small">The owner has accepted {acceptedRef} for this job. In Airtable, set that supplier quote to Accepted (any other back to Submitted) and move the Work Order to Client Quote Accepted.</p>}
          {group && group.key !== "main" && !group.option && (
            <p className="muted small">This job has &ldquo;Quote separately&rdquo; ticked in Airtable, so it has its own quote and number. It doesn&rsquo;t replace, and isn&rsquo;t replaced by, the property&rsquo;s other quote.</p>
          )}
          {!group && <p className="muted">This property has no work orders to quote.</p>}
          {base && (
            <p className="banner small">
              This is a copy of {baseRef ?? "the last issued quote"} ({base.status}), to change and issue as the next version.
              The issued quote and its PDF don&rsquo;t change. To start again from the quote visit, click Rebuild from quote visit.
            </p>
          )}
          {group && <QuoteBuilder
            key={`${group.key}-${draftRow?.id ?? "new"}-${issued.length}`}
            propertyId={id}
            group={group}
            initial={draftRow ? parseDraft(fillFromVisit(draftRow.draft, ctx.items))
              : base ? parseDraft(fillFromVisit(base.draft, ctx.items))
              : defaultDraft(ctx.settings, group.workOrders, ctx.items, inputs!.descriptions)}
            saved={!!draftRow || !!base}
            savedAt={draftRow ? formatDateTime(draftRow.updated_at) : null}
            settings={ctx.settings}
            prices={inputs!.prices}
            openings={openings}
          />}
        </>
      )}

      <h2>Issued quotes</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Quote</th><th>For</th><th>Status</th><th>Issued</th><th>Valid until</th><th>Total (inc GST)</th><th></th></tr></thead>
          <tbody>
            {issued.map((q) => {
              const snap = q.snapshot as QuoteSnapshot;
              return (
                <tr key={q.id}>
                  <td>{snap.ref}</td>
                  <td>{groupLabel.get(q.quote_group as string) ?? (q.quote_group === "main" ? "All jobs" : "Job quoted separately")}</td>
                  <td><span className={`tag ${STATUS_TAG[q.status] ?? ""}`}>{q.status}</span></td>
                  <td>{formatDateTime(q.issued_at)}</td>
                  <td>{formatDate(q.valid_until)}</td>
                  <td>{money(snap.priced.totalCents)}</td>
                  <td className="row">
                    {q.pdf_path && pdfUrl.get(q.pdf_path) && <a href={pdfUrl.get(q.pdf_path)} target="_blank" rel="noreferrer">PDF</a>}
                    {q.status === "issued" && <AcceptButton propertyId={id} quoteId={q.id} quoteName={snap.ref} />}
                    {q.status === "issued" && <CopyLinkButton propertyId={id} quoteId={q.id} />}
                    {q.status === "issued" && <WithdrawButton propertyId={id} quoteId={q.id} />}
                  </td>
                </tr>
              );
            })}
            {issued.length === 0 && <tr><td colSpan={7} className="muted">None yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
