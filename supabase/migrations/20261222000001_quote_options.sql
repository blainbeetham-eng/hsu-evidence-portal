-- Quote options (Blain, 22 Dec 2026): several supplier quotes for one job, each its own owner quote,
-- all open together until the owner accepts one.
-- supplier_quote_options: sell-side fields the sync copies from Airtable Supplier quotes: Client Price
--   (inc GST), VEU discount, Owner Quote Wording, Supplier Quote No, Status and the Work Order link.
--   Never the supplier's price, margin, notes, line items or files. Admin only, like work_order_prices.
-- quotes.quote_group also allows 'wo:<Work Order ID>:<Supplier quote ID>', one group per option, so
--   options never supersede each other.
--
-- Rollback (only while no quote uses an option group): drop table public.supplier_quote_options; alter
-- table public.quotes drop constraint quotes_quote_group_check, add constraint quotes_quote_group_check
-- check (quote_group = 'main' or quote_group ~ '^wo:rec[A-Za-z0-9]{14}$');

create table public.supplier_quote_options (
  id                    text primary key,          -- Airtable Supplier quotes record ID
  work_order_id         text,                      -- Airtable Work Orders record ID
  quote_no              text,
  status                text,
  client_price_inc_gst  numeric(12, 2),
  veu_discount_inc_gst  numeric(12, 2),
  description           text,
  synced_at             timestamptz not null default now(),
  removed_at            timestamptz
);
create index supplier_quote_options_wo_idx on public.supplier_quote_options (work_order_id);

revoke all on public.supplier_quote_options from anon, authenticated;
grant select on public.supplier_quote_options to authenticated;
alter table public.supplier_quote_options enable row level security;
create policy supplier_quote_options_admin on public.supplier_quote_options for select to authenticated
  using ((select app.is_admin()));

alter table public.quotes drop constraint quotes_quote_group_check;
alter table public.quotes add constraint quotes_quote_group_check
  check (quote_group = 'main' or quote_group ~ '^wo:rec[A-Za-z0-9]{14}(:rec[A-Za-z0-9]{14})?$');
