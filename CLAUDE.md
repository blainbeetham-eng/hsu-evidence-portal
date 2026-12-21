# HSU Evidence Portal — notes for Claude

- Build reference: `HSU_Evidence_Portal_Spec.md` (Google Drive, "HSU rentals" folder; search by title).
  Business context: `HSU_Master_Reference.md` (same folder). Update the master reference as the last step of every phase.
- Next.js 16 (App Router). Version-matched docs are in `node_modules/next/dist/docs/`. `middleware.ts` is `src/proxy.ts` in 16.
- Airtable (base `appB1rWuqM3XsYHQz`) is the system of record. The portal reads only; it never writes Pipeline Status.
- Never read, store or display supplier cost, margin or quoted amounts. Supplier quotes is read only through
  `QUOTE_TABLES.quoteOptions` (six owner-facing fields, 22 Dec 2026). The only Airtable fields
  the portal may read are in `src/lib/airtable/allowlist.ts`; `tests/sync/allowlist.test.ts` enforces it.
- Access control lives in Postgres RLS (`supabase/migrations`). Pages read with the signed-in user's client
  (`createClient` in `src/lib/supabase/server.ts`); the secret-key client is only for the sync after authorisation.
  Every policy change needs a test in `tests/db/rls.test.ts`.
- Quote visit (23 Nov 2026, `/visit/[propertyId]`, admin only): field definitions are data in `src/lib/quote-visit.ts`.
  Item measurements are `job_items.details` keys prefixed `q_` (shared with the works stage; `mergeWorksDetails`
  keeps them when the field team saves), whole-job answers are in `quote_visits`, photos are `evidence_files`
  stage `assessment`, `checklist_key = 'quote'`, `hidden = true`.
- Owner quotes, stage 1 (30 Nov 2026, admin only, nothing sent): plan `HSU_Portal_Owner_Quote_Plan.md` (OneDrive
  "HSU Rental/Claude build"). Builder `/properties/[id]/quote`, rate card `/quotes/settings`. Pricing is pure code in
  `src/lib/quote-pricing.ts` (cents; tests in `tests/lib/quote-pricing.test.ts`), terms in `src/lib/quote-terms.ts`
  (`TERMS_REVIEWED` stays false until the lawyer has reviewed them), PDF in `src/lib/quote-pdf.ts`. The only sell-side
  Airtable fields are `QUOTE_TABLES` in the allowlist (Client Price inc GST, VEU discount, Quote Description), synced
  into admin-only `work_order_prices`, never into `work_orders`. Issued quotes are frozen by a trigger.
  8 Dec 2026: the PDF copies Blain's manual Word quote (logo in `src/lib/quote-logo.ts`); each line has the general
  description plus this home's details (`specLines`); draughtproofing totals round to whole dollars; quote numbers are
  `HSU-<date v1 issued>-<street code>` (`quoteRef`; display only, the DB keys on number + version); Preview PDF saves nothing.
  22 Dec 2026, quote options: on a "Quote separately" job priced from suppliers, each Submitted or Accepted supplier
  quote is its own owner quote (group `wo:<WO>:<supplier quote>`, numbers `…-HC-A`, `-B`; table
  `supplier_quote_options`, admin only). They stay open together; Owner accepted (`acceptQuote`) closes the rest.
  Run the whole test suite with `npx vitest run --no-file-parallelism` (parallel PGlite runs out of memory here).
- No secrets in the repo. Values live in `.env.local` and Vercel env vars.
- Keep it simple: Blain prefers the smallest change that solves the real problem.
