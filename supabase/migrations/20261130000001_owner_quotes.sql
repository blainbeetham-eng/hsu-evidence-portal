-- Owner quotes, stage 1 (admin only). 30 Nov 2026.
-- Plan: "HSU Rental/Claude build/HSU_Portal_Owner_Quote_Plan.md" (OneDrive). Nothing here is
-- visible to landlords, agencies or the field team: every table is admin only.
--
-- work_order_prices: sell-side figures the sync copies from Airtable Work Orders for quoting:
--   Client Price (Inc GST), VEU Discount (Inc GST) and Quote Description. Never supplier cost,
--   margin or Supplier quotes data. Kept apart from work_orders so landlord and agency logins
--   (Phase 3) can never read prices through the work_orders policy.
-- quote_settings: the rate card, versioned (a quote records the settings row it used).
-- quotes: one row per quote version. A draft is editable; issuing freezes it (snapshot + PDF).
-- quote_events: who did what to a quote.
--
-- Rollback: drop table quote_events, quotes, quote_settings, work_order_prices; drop sequence
-- quote_number_seq; drop function app.quotes_freeze.

create table public.work_order_prices (
  id                    text primary key,          -- Airtable Work Orders record ID
  client_price_inc_gst  numeric(12, 2),
  veu_discount_inc_gst  numeric(12, 2),
  quote_description     text,
  price_note            text,                      -- e.g. more than one accepted supplier quote
  synced_at             timestamptz not null default now(),
  removed_at            timestamptz
);

create table public.quote_settings (
  id          bigint generated always as identity primary key,
  settings    jsonb not null,
  created_by  uuid references auth.users (id),
  created_at  timestamptz not null default now()
);

-- Blain's rate card, 30 Nov 2026 (all ex GST). Edited on /quotes/settings, which adds a new row.
insert into public.quote_settings (settings) values ('{
  "crewLabel": "Trainer + worker",
  "crewRateCents": 17000,
  "hours": { "base": 2, "oneOver": 3, "bothOver": 4, "doorsOver": 3, "windowsOver": 5 },
  "vseal":    { "label": "V-seal", "rollMetres": 50, "rollCents": 5000 },
  "other":    { "label": "Other sealer (rubber, brush)", "rollMetres": 5, "rollCents": 1700 },
  "fulaseal": { "label": "Fulaseal", "ventsPerTube": 2, "tubeCents": 1500 },
  "sweepCents": 2500,
  "materialsMarkupPct": 10,
  "draughtMarginPct": 25,
  "showerheadCents": 14000,
  "validityDays": 30,
  "depositDays": 7,
  "accreditedPersons": {
    "heating_cooling": { "name": "Creditex Pty Ltd", "abn": "76 105 513 040" },
    "insulation": { "name": "", "abn": "" }
  }
}');

create sequence public.quote_number_seq start 1;

create table public.quotes (
  id           uuid primary key default gen_random_uuid(),
  property_id  text not null,
  number       int not null default nextval('public.quote_number_seq'),
  version      int not null default 1,
  status       text not null default 'draft' check (status in ('draft', 'issued', 'accepted', 'withdrawn', 'superseded')),
  draft        jsonb not null,
  snapshot     jsonb,                  -- frozen priced quote, set when issued
  settings_id  bigint references public.quote_settings (id),
  valid_until  date,
  pdf_path     text,
  created_by   uuid references auth.users (id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  issued_at    timestamptz,
  issued_by    uuid references auth.users (id),
  closed_at    timestamptz,            -- withdrawn or superseded
  unique (number, version),
  check (status = 'draft' or (snapshot is not null and valid_until is not null and issued_at is not null))
);
create index quotes_property_idx on public.quotes (property_id, number desc, version desc);
create unique index quotes_one_draft_per_property on public.quotes (property_id) where status = 'draft';

-- An issued quote never changes: only its status can move on (and closed_at be stamped).
create function app.quotes_freeze() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status <> 'draft' then
    if new.draft is distinct from old.draft or new.snapshot is distinct from old.snapshot
       or new.valid_until is distinct from old.valid_until or new.pdf_path is distinct from old.pdf_path
       or new.number <> old.number or new.version <> old.version or new.property_id <> old.property_id
       or new.settings_id is distinct from old.settings_id or new.issued_at is distinct from old.issued_at then
      raise exception 'quote % v% is issued and cannot be changed', old.number, old.version;
    end if;
    if not (old.status = 'issued' and new.status in ('issued', 'accepted', 'withdrawn', 'superseded'))
       and new.status <> old.status then
      raise exception 'quote % v% can''t go from % to %', old.number, old.version, old.status, new.status;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger quotes_freeze before update on public.quotes for each row execute function app.quotes_freeze();

create table public.quote_events (
  id        bigint generated always as identity primary key,
  quote_id  uuid not null references public.quotes (id),
  event     text not null,
  actor     uuid references auth.users (id),
  at        timestamptz not null default now(),
  detail    jsonb not null default '{}'
);
create index quote_events_quote_idx on public.quote_events (quote_id, at);

revoke all on public.work_order_prices, public.quote_settings, public.quotes, public.quote_events from anon, authenticated;
grant select on public.work_order_prices to authenticated;
grant select, insert on public.quote_settings, public.quote_events to authenticated;
grant select, insert, update on public.quotes to authenticated;
grant usage on sequence public.quote_number_seq to authenticated;

alter table public.work_order_prices enable row level security;
alter table public.quote_settings enable row level security;
alter table public.quotes enable row level security;
alter table public.quote_events enable row level security;

create policy work_order_prices_admin on public.work_order_prices for select to authenticated
  using ((select app.is_admin()));
create policy quote_settings_admin_read on public.quote_settings for select to authenticated
  using ((select app.is_admin()));
create policy quote_settings_admin_insert on public.quote_settings for insert to authenticated
  with check ((select app.is_admin()) and created_by = (select auth.uid()));
create policy quotes_admin on public.quotes for all to authenticated
  using ((select app.is_admin())) with check ((select app.is_admin()));
create policy quote_events_admin_read on public.quote_events for select to authenticated
  using ((select app.is_admin()));
create policy quote_events_admin_insert on public.quote_events for insert to authenticated
  with check ((select app.is_admin()) and actor = (select auth.uid()));
