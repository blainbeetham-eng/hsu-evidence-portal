-- Quote separately (Blain, 11 Dec 2026).
-- work_order_prices.quote_separately: Airtable Work Orders → "Quote separately" (fldjx417Z2ELIJuoT).
--   Kept in the admin-only work_order_prices table, like the other quoting fields.
-- quotes.quote_group: which quote a row belongs to. 'main' = every job at the property not quoted
--   separately; 'wo:<Work Order ID>' = that one job's own quote. A new draft becomes the next version
--   of the last quote in the same group only, so one job's quote never supersedes another's.
--   One draft per property and group.
--
-- Rollback: drop index quotes_one_draft_per_group; create unique index quotes_one_draft_per_property
-- on public.quotes (property_id) where status = 'draft'; alter table public.quotes drop column
-- quote_group; alter table public.work_order_prices drop column quote_separately.

alter table public.work_order_prices add column quote_separately boolean not null default false;

alter table public.quotes add column quote_group text not null default 'main'
  check (quote_group = 'main' or quote_group ~ '^wo:rec[A-Za-z0-9]{14}$');

drop index public.quotes_one_draft_per_property;
create unique index quotes_one_draft_per_group on public.quotes (property_id, quote_group) where status = 'draft';
