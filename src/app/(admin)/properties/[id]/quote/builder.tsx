"use client";
import { useMemo, useState, useTransition } from "react";
import { GAS_CHECK_DEFAULT_CENTS, money, priceQuote, showerMargin, suggestedHours, type DraftQuote, type DraftSection, type QuoteSettings, type SupplierPrice } from "@/lib/quote-pricing";
import type { ActionResult } from "../actions";
import { missingJobs, type QuoteGroup } from "@/lib/quote-groups";
import { acceptQuote, issueQuote, previewQuotePdf, quoteLink, resetQuoteDraft, saveQuoteDraft, withdrawQuote } from "./actions";

// Owner quote builder (stage 1). The preview uses the same pricing code as Issue.

function Result({ r }: { r: ActionResult | null }) {
  if (!r) return null;
  return <p className={`small ${r.ok ? "muted" : "error"}`} role="status">{r.message}</p>;
}

const toCents = (v: string) => (v.trim() === "" ? 0 : Math.round(Number(v) * 100) || 0);
const toDollars = (c: number | null) => (c ? (c / 100).toFixed(2) : "");
const num = (v: string) => (v.trim() === "" ? 0 : Number(v) || 0);

export function QuoteBuilder(props: {
  propertyId: string;
  group: QuoteGroup;
  initial: DraftQuote;
  saved: boolean;
  savedAt: string | null;
  settings: QuoteSettings;
  prices: Record<string, SupplierPrice>;
  openings: Record<string, { doors: number; windows: number }>;
}) {
  const { settings: s, prices } = props;
  const [draft, setDraft] = useState<DraftQuote>(props.initial);
  const [dirty, setDirty] = useState(!props.saved);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  const priced = useMemo(() => priceQuote(draft, s, prices), [draft, s, prices]);
  const problems = useMemo(() => [...priced.problems, ...missingJobs(draft, props.group)], [priced, draft, props.group]);

  const update = (next: DraftQuote) => { setDraft(next); setDirty(true); };
  const setSection = (i: number, patch: Partial<DraftSection>) =>
    update({ ...draft, sections: draft.sections.map((x, n) => (n === i ? ({ ...x, ...patch } as DraftSection) : x)) });
  const run = (fn: () => Promise<ActionResult>, after?: (r: ActionResult) => void) =>
    start(async () => { const r = await fn(); setResult(r); after?.(r); });

  // Opens the owner's PDF for the current form in a new tab. Saves nothing. The tab is opened
  // before the server call so the browser doesn't block it as a pop-up.
  const preview = () => {
    const tab = window.open("", "_blank");
    start(async () => {
      const r = await previewQuotePdf(props.propertyId, props.group.key, draft);
      setResult(r);
      if (!r.ok || !r.pdfBase64) { tab?.close(); return; }
      const bytes = Uint8Array.from(atob(r.pdfBase64), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      if (tab) tab.location.href = url; else window.open(url, "_blank");
    });
  };

  const lineFor = (woId: string) => priced.lines.find((l) => l.workOrderId === woId);

  return (
    <div className="stack">
      {draft.sections.length === 0 && <p className="muted">This property has no work orders to quote.</p>}

      {draft.sections.map((sec, i) => {
        const line = lineFor(sec.workOrderId);
        return (
          <section key={sec.workOrderId} className={`card stack ${sec.include ? "" : "is-hidden"}`}>
            <div className="row spread">
              <label className="row"><input type="checkbox" checked={sec.include} onChange={(e) => setSection(i, { include: e.target.checked })} /> <strong>Include</strong></label>
              {sec.include && line && <strong>{money(line.exGstCents)} ex GST</strong>}
            </div>
            <label>Title on the quote<input value={sec.title} onChange={(e) => setSection(i, { title: e.target.value })} /></label>
            <label>Description (the owner sees this)
              <textarea rows={4} value={sec.description} onChange={(e) => setSection(i, { description: e.target.value })} />
            </label>
            {sec.include && line?.spec && line.spec.length > 0 && (
              <div className="small">
                <span className="muted">Listed under the description for this home (from the rows below):</span>
                <ul>{line.spec.map((t) => <li key={t}>{t}</li>)}</ul>
              </div>
            )}

            {sec.type === "draughtproofing" && (() => {
              const o = props.openings[sec.workOrderId] ?? { doors: 0, windows: 0 };
              const b = line?.breakdown;
              return (
                <>
                  <div className="row">
                    <label>Hours <input type="number" min={0} step={0.5} value={sec.hours} onChange={(e) => setSection(i, { hours: num(e.target.value) })} style={{ width: "6rem" }} /></label>
                    <label>Margin % <input type="number" min={0} step={1} value={sec.marginPct} onChange={(e) => setSection(i, { marginPct: num(e.target.value) })} style={{ width: "6rem" }} /></label>
                    <label>Vents to seal <input type="number" min={0} step={1} value={sec.vents} onChange={(e) => setSection(i, { vents: Math.round(num(e.target.value)) })} style={{ width: "6rem" }} /></label>
                  </div>
                  <label className="row">
                    <input type="checkbox" checked={!!sec.gasCheck} onChange={(e) => setSection(i, { gasCheck: e.target.checked })} />
                    <span>
                      Add a pre-draughtproofing gas safety check ({money(s.gasCheckCents ?? GAS_CHECK_DEFAULT_CENTS)} ex GST, its own line)
                      <span className="muted small"> when the home has gas, no check in the last 6 months, and none due before the next lease</span>
                    </span>
                  </label>
                  <p className="muted small">
                    Quote visit: {o.doors} door{o.doors === 1 ? "" : "s"}, {o.windows} window{o.windows === 1 ? "" : "s"} needing sealing. Rule suggests {suggestedHours(s, o.doors, o.windows)} hours ({s.crewLabel}, {money(s.crewRateCents)}/hr).
                  </p>
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Door or window</th><th>Qty</th><th>Seal (m)</th><th>Sealer</th><th>Sweeps</th><th></th></tr></thead>
                      <tbody>
                        {sec.items.map((it, k) => {
                          const setItem = (patch: Partial<typeof it>) => setSection(i, { items: sec.items.map((x, n) => (n === k ? { ...x, ...patch } : x)) });
                          return (
                            <tr key={it.id || k}>
                              <td><input value={it.label} onChange={(e) => setItem({ label: e.target.value })} /> <span className="muted small">{it.kind}</span></td>
                              <td><input type="number" min={1} step={1} value={it.qty ?? 1} onChange={(e) => setItem({ qty: Math.max(1, Math.round(num(e.target.value))) })} style={{ width: "4.5rem" }} title="How many of these, for the list on the quote. The metres already include them." /></td>
                              <td><input type="number" min={0} step={0.1} value={Math.round(it.metres * 100) / 100} onChange={(e) => setItem({ metres: num(e.target.value) })} style={{ width: "6rem" }} /></td>
                              <td>
                                <select value={it.sealer} onChange={(e) => setItem({ sealer: e.target.value === "other" ? "other" : "vseal" })}>
                                  <option value="vseal">{s.vseal.label}</option>
                                  <option value="other">{s.other.label}</option>
                                </select>
                              </td>
                              <td><input type="number" min={0} step={1} value={it.sweeps} onChange={(e) => setItem({ sweeps: Math.round(num(e.target.value)) })} style={{ width: "5rem" }} /></td>
                              <td><button type="button" className="secondary" onClick={() => setSection(i, { items: sec.items.filter((_, n) => n !== k) })}>Remove</button></td>
                            </tr>
                          );
                        })}
                        {sec.items.length === 0 && <tr><td colSpan={6} className="muted">No doors or windows. Add them on the quote visit page, then rebuild the draft.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                  <button type="button" className="secondary" onClick={() => setSection(i, { items: [...sec.items, { id: `manual-${Date.now()}`, label: "Extra seal", kind: "door", qty: 1, metres: 0, sealer: "vseal", sweeps: 0 }] })}>Add a row</button>
                  {b && (
                    <details>
                      <summary className="small">How this price is made (only you see this)</summary>
                      <table className="small">
                        <tbody>
                          <tr><td>Labour: {b.hours} hrs × {money(s.crewRateCents)}</td><td>{money(b.labourCents)}</td></tr>
                          <tr><td>{s.vseal.label}: {b.vsealMetres.toFixed(1)} m → {b.vsealRolls} roll{b.vsealRolls === 1 ? "" : "s"} × {money(s.vseal.rollCents)}</td><td>{money(b.vsealRolls * s.vseal.rollCents)}</td></tr>
                          <tr><td>{s.other.label}: {b.otherMetres.toFixed(1)} m → {b.otherRolls} roll{b.otherRolls === 1 ? "" : "s"} × {money(s.other.rollCents)}</td><td>{money(b.otherRolls * s.other.rollCents)}</td></tr>
                          <tr><td>{s.fulaseal.label}: {b.vents} vent{b.vents === 1 ? "" : "s"} → {b.tubes} tube{b.tubes === 1 ? "" : "s"} × {money(s.fulaseal.tubeCents)}</td><td>{money(b.tubes * s.fulaseal.tubeCents)}</td></tr>
                          <tr><td>Door sweeps: {b.sweeps} × {money(s.sweepCents)}</td><td>{money(b.sweeps * s.sweepCents)}</td></tr>
                          <tr><td>Materials at cost {money(b.materialsCostCents)} + {s.materialsMarkupPct}%</td><td>{money(b.materialsSellCents)}</td></tr>
                          <tr><td>Margin {b.marginPct}% on {money(b.labourCents + b.materialsSellCents)}, total rounded to the dollar</td><td>{money(b.marginCents)}</td></tr>
                          <tr><td><strong>Line total (ex GST)</strong></td><td><strong>{money(line!.exGstCents)}</strong></td></tr>
                        </tbody>
                      </table>
                    </details>
                  )}
                </>
              );
            })()}

            {sec.type === "showerhead" && (
              <div className="stack">
                <div className="row">
                  <label>Showerheads <input type="number" min={0} step={1} value={sec.count} onChange={(e) => setSection(i, { count: Math.round(num(e.target.value)) })} style={{ width: "6rem" }} /></label>
                  <label>Margin % <input type="number" min={0} step={1} value={showerMargin(sec, s)} onChange={(e) => setSection(i, { marginPct: num(e.target.value) })} style={{ width: "6rem" }} /></label>
                </div>
                <p className="muted small">
                  Only you see this: {sec.count} × {money(s.showerheadCents)} cost (supplied and installed) = {money(sec.count * s.showerheadCents)}, plus {showerMargin(sec, s)}% margin, rounded to the dollar.
                </p>
              </div>
            )}

            {sec.type === "supplier" && (() => {
              const p = prices[sec.workOrderId];
              return (
                <p className="small">
                  {p?.clientPriceIncGst != null
                    ? <>Airtable: Client Price {money(Math.round(p.clientPriceIncGst * 100))} inc GST{p.veuDiscountIncGst ? `, VEU discount ${money(Math.round(p.veuDiscountIncGst * 100))} inc GST` : ", no VEU discount"}.{" "}
                        {line?.rebateCents ? <>On the quote: {money(line.exGstCents)} ex GST before the rebate, and {money(line.rebateCents)} VEU discount (inc GST) off the total{line.accreditedPerson ? ` (${line.accreditedPerson.name})` : ""}.</> : <>On the quote: {money(line?.exGstCents ?? 0)} ex GST.</>}</>
                    : <span className="error">{p?.note ?? "No accepted supplier quote with a Client Price in Airtable yet."}</span>}
                </p>
              );
            })()}
          </section>
        );
      })}

      <section className="card stack">
        <strong>Extra lines</strong>
        <p className="muted small">Amounts ex GST. Use a minus for a discount.</p>
        {draft.extras.map((e, k) => (
          <div key={e.id} className="row">
            <input placeholder="Description" value={e.description} onChange={(ev) => update({ ...draft, extras: draft.extras.map((x, n) => (n === k ? { ...x, description: ev.target.value } : x)) })} />
            <input type="number" step={0.01} placeholder="0.00" defaultValue={toDollars(e.amountCents)} onChange={(ev) => update({ ...draft, extras: draft.extras.map((x, n) => (n === k ? { ...x, amountCents: toCents(ev.target.value) } : x)) })} style={{ width: "8rem" }} />
            <button type="button" className="secondary" onClick={() => update({ ...draft, extras: draft.extras.filter((_, n) => n !== k) })}>Remove</button>
          </div>
        ))}
        <button type="button" className="secondary" onClick={() => update({ ...draft, extras: [...draft.extras, { id: `extra-${Date.now()}`, description: "", amountCents: 0 }] })}>Add an extra line</button>
        <label>Deposit, inc GST (optional, due within {s.depositDays} days of acceptance)
          <input type="number" min={0} step={0.01} placeholder="No deposit" defaultValue={toDollars(draft.depositCents)} onChange={(e) => update({ ...draft, depositCents: toCents(e.target.value) || null })} style={{ width: "10rem" }} />
        </label>
      </section>

      <section className="card stack">
        <strong>Preview of totals</strong>
        <table>
          <tbody>
            {priced.lines.map((l, k) => <tr key={k}><td>{l.title}</td><td>{money(l.exGstCents)}</td></tr>)}
            <tr><td>Subtotal (ex GST){priced.rebatesCents > 0 ? ", before VEU discounts" : ""}</td><td>{money(priced.subtotalCents)}</td></tr>
            <tr><td>GST</td><td>{money(priced.gstCents)}</td></tr>
            {priced.rebatesCents > 0 && <>
              <tr><td>Total before VEU discounts (inc GST)</td><td>{money(priced.totalBeforeRebatesCents)}</td></tr>
              <tr><td>VEU discounts (inc GST)</td><td>{money(-priced.rebatesCents)}</td></tr>
            </>}
            <tr><td><strong>Total payable (inc GST)</strong></td><td><strong>{money(priced.totalCents)}</strong></td></tr>
            {priced.depositCents && <tr><td>Deposit (inc GST)</td><td>{money(priced.depositCents)}</td></tr>}
          </tbody>
        </table>
        {problems.length > 0 && (
          <div className="banner warn small">
            <strong>To fix before issuing:</strong>
            <ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul>
          </div>
        )}
      </section>

      <div className="row">
        <button disabled={pending} onClick={() => run(() => saveQuoteDraft(props.propertyId, props.group.key, draft), (r) => r.ok && setDirty(false))}>{pending ? "Working…" : "Save draft"}</button>
        <button className="secondary" disabled={pending} onClick={preview}>Preview PDF</button>
        <button
          disabled={pending || problems.length > 0}
          onClick={() => { if (confirm("Issue this quote? It will be frozen and a PDF made. Nothing is sent.")) run(() => issueQuote(props.propertyId, props.group.key, draft), (r) => r.ok && setDirty(false)); }}
        >Issue (freeze and make PDF)</button>
        <button
          className="secondary"
          disabled={pending}
          onClick={() => { if (confirm("Replace this draft with a fresh one from the quote visit and Airtable? Your edits will be lost.")) run(() => resetQuoteDraft(props.propertyId, props.group.key), (r) => { if (r.ok) location.reload(); }); }}
        >Rebuild from quote visit</button>
        <span className="muted small">{dirty ? "Unsaved changes" : props.savedAt ? `Saved ${props.savedAt}` : ""}</span>
      </div>
      <Result r={result} />
    </div>
  );
}

export function WithdrawButton({ propertyId, quoteId }: { propertyId: string; quoteId: string }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  return (
    <>
      <button className="secondary" disabled={pending} onClick={() => { if (confirm("Withdraw this quote? It can no longer be accepted.")) start(async () => setResult(await withdrawQuote(propertyId, quoteId))); }}>Withdraw</button>
      <Result r={result} />
    </>
  );
}

/** Records that the owner chose this quote, and closes the job's other options. */
export function AcceptButton({ propertyId, quoteId, quoteName }: { propertyId: string; quoteId: string; quoteName: string }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  return (
    <>
      <button disabled={pending} onClick={() => { if (confirm(`Has the owner accepted ${quoteName}? Any other open quotes for the same job will be closed. This can't be undone.`)) start(async () => setResult(await acceptQuote(propertyId, quoteId))); }}>Owner accepted</button>
      <Result r={result} />
    </>
  );
}

/** Copies a link to the issued quote's PDF, for sending to the owner instead of an attachment. */
export function CopyLinkButton({ propertyId, quoteId }: { propertyId: string; quoteId: string }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<(ActionResult & { url?: string }) | null>(null);
  const [copied, setCopied] = useState(false);
  const make = () =>
    start(async () => {
      const r = await quoteLink(propertyId, quoteId);
      let ok = false;
      if (r.url) { try { await navigator.clipboard.writeText(r.url); ok = true; } catch { ok = false; } }
      setCopied(ok);
      setResult(r);
    });
  return (
    <>
      <button className="secondary" disabled={pending} onClick={make}>{pending ? "Working…" : "Copy link"}</button>
      {result && !result.ok && <Result r={result} />}
      {result?.ok && result.url && (
        <span className="small">
          {copied ? result.message : "Copy this link:"}{" "}
          {!copied && <input readOnly value={result.url} onFocus={(e) => e.target.select()} style={{ width: "16rem" }} />}
        </span>
      )}
    </>
  );
}
