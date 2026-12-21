// Owner quotes, stage 1 (30 Nov 2026): prices, settings and quotes are admin only, and an
// issued quote can't be changed. Same harness as rls.test.ts.
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createTestDb, type Claims } from "./harness";

const U = {
  admin: "00000000-0000-0000-0000-000000000001",
  agency1: "00000000-0000-0000-0000-000000000002",
  landlordC1: "00000000-0000-0000-0000-000000000004",
  field: "00000000-0000-0000-0000-000000000008",
};
const Q1 = "11111111-1111-1111-1111-111111111111";
const Q2 = "22222222-2222-2222-2222-222222222222";

const SEED = `
  insert into auth.users (id) values ${Object.values(U).map((id) => `('${id}')`).join(",")};
  insert into public.agencies (id, name) values ('recA1', 'Agency One');
  insert into public.contacts (id, name, email, consent_status) values ('recC1', 'Landlord One', 'one@example.com', 'Granted');
  insert into public.properties (id, address, agency_id, current_landlord_ids) values ('recP1', '1 One St', 'recA1', '{recC1}');
  insert into public.work_orders (id, property_id, activity_type) values ('recW1', 'recP1', 'Insulation');
  insert into public.work_order_prices (id, client_price_inc_gst, veu_discount_inc_gst) values ('recW1', 3300, 1100);
  insert into public.supplier_quote_options (id, work_order_id, status, client_price_inc_gst) values ('recO1', 'recW1', 'Submitted', 7623);
  insert into public.profiles (id, role, agency_id, contact_id, supplier_org_id) values
    ('${U.admin}', 'admin', null, null, null),
    ('${U.agency1}', 'agency_user', 'recA1', null, null),
    ('${U.landlordC1}', 'landlord', null, 'recC1', null),
    ('${U.field}', 'field_team', null, null, null);
  insert into public.field_assignments (work_order_id, assigned_by) values ('recW1', '${U.admin}');
  insert into public.quotes (id, property_id, status, draft, snapshot, settings_id, valid_until, issued_at)
    values ('${Q1}', 'recP1', 'issued', '{"sections":[]}', '{"totalCents": 330000}', 1, '2026-12-30', now());
  insert into public.quotes (id, property_id, number, version, draft) values ('${Q2}', 'recP1', 1, 2, '{"sections":[]}');
  insert into public.quote_events (quote_id, event, actor) values ('${Q1}', 'issued', '${U.admin}');
`;

let db: PGlite;
beforeAll(async () => {
  db = await createTestDb();
  await db.exec(SEED);
});

const aal2 = (sub: string): Claims => ({ sub, aal: "aal2" });
const aal1 = (sub: string): Claims => ({ sub, aal: "aal1" });
const TABLES = ["supplier_quote_options", "work_order_prices", "quote_settings", "quotes", "quote_events"];

describe("owner quotes: access", () => {
  it("admin with MFA reads prices, settings, quotes and events", async () => {
    await as(db, aal2(U.admin), async (tx) => {
      for (const t of TABLES) expect((await tx.query(`select * from public.${t}`)).rows.length, t).toBeGreaterThan(0);
      const s = await tx.query<{ settings: { crewRateCents: number; draughtMarginPct: number } }>("select settings from public.quote_settings order by id limit 1");
      expect(s.rows[0].settings).toMatchObject({ crewRateCents: 17000, draughtMarginPct: 25 });
    });
  });

  it("no one else sees any of it: admin without MFA, field team, landlord, agency, anon", async () => {
    for (const c of [aal1(U.admin), aal1(U.field), aal2(U.landlordC1), aal2(U.agency1)]) {
      await as(db, c, async (tx) => {
        for (const t of TABLES) expect((await tx.query(`select * from public.${t}`)).rows, t).toHaveLength(0);
      });
    }
    for (const t of TABLES) {
      await as(db, "anon", async (tx) => {
        await expect(tx.query(`select * from public.${t}`), t).rejects.toThrow(/permission denied/);
      });
    }
  });

  it("only the sync (not a signed-in user) writes prices", async () => {
    await as(db, aal2(U.admin), async (tx) => {
      await expect(tx.exec("update public.work_order_prices set client_price_inc_gst = 1")).rejects.toThrow(/permission denied/);
    });
    await as(db, aal2(U.admin), async (tx) => {
      await expect(tx.exec("update public.supplier_quote_options set client_price_inc_gst = 1")).rejects.toThrow(/permission denied/);
    });
  });

  it("a landlord can't create a quote or settings", async () => {
    await as(db, aal2(U.landlordC1), async (tx) => {
      await expect(tx.exec(`insert into public.quotes (property_id, draft) values ('recP1', '{}')`)).rejects.toThrow(/row-level security/);
    });
    await as(db, aal2(U.landlordC1), async (tx) => {
      await expect(tx.exec(`insert into public.quote_settings (settings, created_by) values ('{}', '${U.landlordC1}')`)).rejects.toThrow(/row-level security/);
    });
  });
});

describe("owner quotes: issued quotes are frozen", () => {
  it("admin can edit a draft", async () => {
    await as(db, aal2(U.admin), async (tx) => {
      await tx.exec(`update public.quotes set draft = '{"sections":[1]}' where id = '${Q2}'`);
    });
  });

  it("an issued quote's content can't change, but it can be withdrawn", async () => {
    await as(db, aal2(U.admin), async (tx) => {
      await expect(tx.exec(`update public.quotes set snapshot = '{"totalCents": 1}' where id = '${Q1}'`)).rejects.toThrow(/cannot be changed/);
    });
    await as(db, aal2(U.admin), async (tx) => {
      await expect(tx.exec(`update public.quotes set valid_until = '2027-06-01' where id = '${Q1}'`)).rejects.toThrow(/cannot be changed/);
    });
    await as(db, aal2(U.admin), async (tx) => {
      await tx.exec(`update public.quotes set status = 'withdrawn', closed_at = now() where id = '${Q1}'`);
      await expect(tx.exec(`update public.quotes set status = 'issued' where id = '${Q1}'`)).rejects.toThrow(/can't go from withdrawn/);
    });
  });

  it("a draft can't be marked issued without its snapshot, and a property has one draft at a time", async () => {
    await as(db, aal2(U.admin), async (tx) => {
      await expect(tx.exec(`update public.quotes set status = 'issued' where id = '${Q2}'`)).rejects.toThrow(/check constraint/);
    });
    await as(db, aal2(U.admin), async (tx) => {
      await expect(tx.exec(`insert into public.quotes (property_id, draft) values ('recP1', '{}')`)).rejects.toThrow(/duplicate key/);
    });
  });

  it("a job quoted separately has its own draft, and only valid group names are allowed", async () => {
    const insert = (group: string) => `insert into public.quotes (property_id, quote_group, draft) values ('recP1', '${group}', '{}')`;
    await as(db, aal2(U.admin), async (tx) => {
      await tx.exec(insert("wo:recW1AAAAAAAAAAAA")); // alongside the main draft Q2
      await expect(tx.exec(insert("wo:recW1AAAAAAAAAAAA"))).rejects.toThrow(/duplicate key/);
    });
    await as(db, aal2(U.admin), async (tx) => {
      await tx.exec(insert("wo:recW1AAAAAAAAAAAA:recO1AAAAAAAAAAAA")); // two options for one job, drafted together
      await tx.exec(insert("wo:recW1AAAAAAAAAAAA:recO2AAAAAAAAAAAA"));
    });
    await as(db, aal2(U.admin), async (tx) => {
      await expect(tx.exec(insert("wo:recW1AAAAAAAAAAAA:bad"))).rejects.toThrow(/check constraint/);
    });
    await as(db, aal2(U.admin), async (tx) => {
      await expect(tx.exec(insert("other"))).rejects.toThrow(/check constraint/);
    });
  });
});
