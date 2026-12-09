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
import { CopyLinkButton, QuoteBuilder, WithdrawButton } from "./builder";

export const metadata = { title: "Quote — HomeStar Evidence Portal" };

// Owner quote builder (stage 1, 30 Nov 2026). Admin only; nothing here is sent to anyone.

const STATUS_TAG: Record<string, string> = { issued: "", accepted: "", withdrawn: "bad", superseded: "warn" };

export default async function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const supabase = await createClient();
  const ctx = await loadQuoteContext(supabase, id);
  if (!ctx) notFound();

  const { data: quoteRows } = await supabase.from("quotes")
    .select("id, number, version, status, draft, snapshot, valid_until, pdf_path, issued_at, updated_at")
    .eq("property_id", id).order("number", { ascending: false }).order("version", { ascending: false });
  const quotes = quoteRows ?? [];
  const draftRow = quotes.find((q) => q.status === "draft");
  const issued = quotes.filter((q) => q.status !== "draft");
  // With no draft, start from the latest issued quote (a revision), not the defaults: otherwise the builder's
  // totals look like a different quote from the PDF you just issued (Blain, 10 Dec 2026).
  const base = !draftRow ? issued.find((q) => q.draft) : undefined;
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
              <span className="muted">Insulation and heating/cooling come from the accepted supplier quote in Airtable. Change them there, then sync.</span>
            </dd>
            <dt>Rate card</dt><dd><Link href="/quotes/settings">Quote settings</Link></dd>
          </dl>
          <form action={syncNow} className="stack"><SyncButton /></form>

          {base && (
            <p className="banner small">
              This is a copy of {baseRef ?? "the last issued quote"} ({base.status}), to change and issue as the next version.
              The issued quote and its PDF don&rsquo;t change. To start again from the quote visit, click Rebuild from quote visit.
            </p>
          )}
          <QuoteBuilder
            key={`${draftRow?.id ?? "new"}-${issued.length}`}
            propertyId={id}
            initial={draftRow ? parseDraft(fillFromVisit(draftRow.draft, ctx.items))
              : base ? parseDraft(fillFromVisit(base.draft, ctx.items))
              : defaultDraft(ctx.settings, ctx.workOrders, ctx.items, ctx.descriptions)}
            saved={!!draftRow || !!base}
            savedAt={draftRow ? formatDateTime(draftRow.updated_at) : null}
            settings={ctx.settings}
            prices={ctx.prices}
            openings={openings}
          />
        </>
      )}

      <h2>Issued quotes</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Quote</th><th>Status</th><th>Issued</th><th>Valid until</th><th>Total (inc GST)</th><th></th></tr></thead>
          <tbody>
            {issued.map((q) => {
              const snap = q.snapshot as QuoteSnapshot;
              return (
                <tr key={q.id}>
                  <td>{snap.ref}</td>
                  <td><span className={`tag ${STATUS_TAG[q.status] ?? ""}`}>{q.status}</span></td>
                  <td>{formatDateTime(q.issued_at)}</td>
                  <td>{formatDate(q.valid_until)}</td>
                  <td>{money(snap.priced.totalCents)}</td>
                  <td className="row">
                    {q.pdf_path && pdfUrl.get(q.pdf_path) && <a href={pdfUrl.get(q.pdf_path)} target="_blank" rel="noreferrer">PDF</a>}
                    {q.status === "issued" && <CopyLinkButton propertyId={id} quoteId={q.id} />}
                    {q.status === "issued" && <WithdrawButton propertyId={id} quoteId={q.id} />}
                  </td>
                </tr>
              );
            })}
            {issued.length === 0 && <tr><td colSpan={6} className="muted">None yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
