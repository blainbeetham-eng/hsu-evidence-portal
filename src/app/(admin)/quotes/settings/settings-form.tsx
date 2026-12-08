"use client";
import { useState, useTransition } from "react";
import { GAS_CHECK_DEFAULT_CENTS, SHOWERHEAD_MARGIN_DEFAULT_PCT, type QuoteSettings } from "@/lib/quote-pricing";
import { saveQuoteSettings, type SettingsResult } from "./actions";

// Dollar fields are edited in dollars and stored in cents.

export function SettingsForm({ initial }: { initial: QuoteSettings }) {
  const [s, setS] = useState<QuoteSettings>(initial);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<SettingsResult | null>(null);

  const dollars = (label: string, cents: number, set: (c: number) => void) => (
    <label>{label} ($)
      <input type="number" min={0} step={0.01} defaultValue={(cents / 100).toFixed(2)} onChange={(e) => set(Math.round(Number(e.target.value) * 100))} style={{ width: "8rem" }} />
    </label>
  );
  const number = (label: string, v: number, set: (n: number) => void, step = 1) => (
    <label>{label}
      <input type="number" min={0} step={step} value={v} onChange={(e) => set(Number(e.target.value))} style={{ width: "6rem" }} />
    </label>
  );
  const text = (label: string, v: string, set: (t: string) => void) => (
    <label>{label}<input value={v} onChange={(e) => set(e.target.value)} /></label>
  );

  return (
    <div className="stack">
      <section className="card stack">
        <strong>Labour</strong>
        <div className="row">
          {text("Crew", s.crewLabel, (v) => setS({ ...s, crewLabel: v }))}
          {dollars("Crew rate per hour", s.crewRateCents, (c) => setS({ ...s, crewRateCents: c }))}
        </div>
        <div className="row">
          {number("Hours, standard", s.hours.base, (v) => setS({ ...s, hours: { ...s.hours, base: v } }), 0.5)}
          {number("More than … doors", s.hours.doorsOver, (v) => setS({ ...s, hours: { ...s.hours, doorsOver: v } }))}
          {number("or more than … windows", s.hours.windowsOver, (v) => setS({ ...s, hours: { ...s.hours, windowsOver: v } }))}
          {number("Hours if one is over", s.hours.oneOver, (v) => setS({ ...s, hours: { ...s.hours, oneOver: v } }), 0.5)}
          {number("Hours if both are over", s.hours.bothOver, (v) => setS({ ...s, hours: { ...s.hours, bothOver: v } }), 0.5)}
        </div>
      </section>

      <section className="card stack">
        <strong>Materials (at cost, charged in whole rolls and tubes)</strong>
        <div className="row">
          {text("Sealer 1", s.vseal.label, (v) => setS({ ...s, vseal: { ...s.vseal, label: v } }))}
          {number("Metres per roll", s.vseal.rollMetres, (v) => setS({ ...s, vseal: { ...s.vseal, rollMetres: v } }), 0.5)}
          {dollars("Per roll", s.vseal.rollCents, (c) => setS({ ...s, vseal: { ...s.vseal, rollCents: c } }))}
        </div>
        <div className="row">
          {text("Sealer 2", s.other.label, (v) => setS({ ...s, other: { ...s.other, label: v } }))}
          {number("Metres per roll", s.other.rollMetres, (v) => setS({ ...s, other: { ...s.other, rollMetres: v } }), 0.5)}
          {dollars("Per roll", s.other.rollCents, (c) => setS({ ...s, other: { ...s.other, rollCents: c } }))}
        </div>
        <div className="row">
          {text("Vent sealant", s.fulaseal.label, (v) => setS({ ...s, fulaseal: { ...s.fulaseal, label: v } }))}
          {number("Vents per tube", s.fulaseal.ventsPerTube, (v) => setS({ ...s, fulaseal: { ...s.fulaseal, ventsPerTube: v } }))}
          {dollars("Per tube", s.fulaseal.tubeCents, (c) => setS({ ...s, fulaseal: { ...s.fulaseal, tubeCents: c } }))}
        </div>
        <div className="row">
          {dollars("Door sweep, each", s.sweepCents, (c) => setS({ ...s, sweepCents: c }))}
          {number("Materials markup %", s.materialsMarkupPct, (v) => setS({ ...s, materialsMarkupPct: v }))}
        </div>
      </section>

      <section className="card stack">
        <strong>Margin, showerheads and quote terms</strong>
        <div className="row">
          {number("Draughtproofing margin % (default; change it on each quote)", s.draughtMarginPct, (v) => setS({ ...s, draughtMarginPct: v }))}
          {dollars("Showerhead cost, supplied and installed", s.showerheadCents, (c) => setS({ ...s, showerheadCents: c }))}
          {number("Showerhead margin % (default; change it on each quote)", s.showerheadMarginPct ?? SHOWERHEAD_MARGIN_DEFAULT_PCT, (v) => setS({ ...s, showerheadMarginPct: v }))}
          {dollars("Pre-draughtproofing gas safety check (margin included)", s.gasCheckCents ?? GAS_CHECK_DEFAULT_CENTS, (c) => setS({ ...s, gasCheckCents: c }))}
        </div>
        <div className="row">
          {number("Quote valid for (days)", s.validityDays, (v) => setS({ ...s, validityDays: v }))}
          {number("Deposit due within (days)", s.depositDays, (v) => setS({ ...s, depositDays: v }))}
        </div>
      </section>

      <section className="card stack">
        <strong>Accredited Persons (VEU)</strong>
        <p className="muted small">Named on any line with a VEU discount. A quote with a discount can&rsquo;t be issued while its Accredited Person is blank.</p>
        {(["heating_cooling", "insulation"] as const).map((k) => (
          <div key={k} className="row">
            <span style={{ width: "9rem" }}>{k === "heating_cooling" ? "Heating/cooling" : "Insulation"}</span>
            {text("Legal name", s.accreditedPersons[k]?.name ?? "", (v) => setS({ ...s, accreditedPersons: { ...s.accreditedPersons, [k]: { ...s.accreditedPersons[k], name: v } } }))}
            {text("ABN", s.accreditedPersons[k]?.abn ?? "", (v) => setS({ ...s, accreditedPersons: { ...s.accreditedPersons, [k]: { ...s.accreditedPersons[k], abn: v } } }))}
          </div>
        ))}
      </section>

      <div className="row">
        <button disabled={pending} onClick={() => start(async () => setResult(await saveQuoteSettings(s)))}>{pending ? "Saving…" : "Save settings"}</button>
      </div>
      {result && <p className={`small ${result.ok ? "muted" : "error"}`} role="status">{result.message}</p>}
    </div>
  );
}
