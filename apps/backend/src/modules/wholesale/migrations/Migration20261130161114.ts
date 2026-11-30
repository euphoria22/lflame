import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261130161114 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_member" drop constraint if exists "wholesale_member_email_unique";`);
    this.addSql(`create table if not exists "wholesale_deposit" ("id" text not null, "partner_id" text not null, "amount" real not null, "kind" text check ("kind" in ('sale', 'buyout', 'adjust')) not null, "order_id" text null, "note" text null, "who" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "wholesale_deposit_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_wholesale_deposit_partner_id" ON "wholesale_deposit" ("partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_wholesale_deposit_deleted_at" ON "wholesale_deposit" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "wholesale_member" ("id" text not null, "partner_id" text not null, "email" text not null, "name" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "wholesale_member_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_wholesale_member_partner_id" ON "wholesale_member" ("partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_wholesale_member_email_unique" ON "wholesale_member" ("email") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_wholesale_member_deleted_at" ON "wholesale_member" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "wholesale_settlement" ("id" text not null, "partner_id" text not null, "period_to" text not null, "site_owed" real not null, "commission" real not null, "net" real not null, "orders" integer not null, "order_ids" jsonb null, "who" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "wholesale_settlement_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_wholesale_settlement_partner_id" ON "wholesale_settlement" ("partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_wholesale_settlement_deleted_at" ON "wholesale_settlement" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "wholesale_order" add column if not exists "imported" boolean not null default false, add column if not exists "sale_pct" real null, add column if not exists "deposit_k" real null;`);

    this.addSql(`alter table if exists "wholesale_partner" add column if not exists "sale_enabled" boolean not null default false, add column if not exists "deposit_k" real not null default 2;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "wholesale_deposit" cascade;`);

    this.addSql(`drop table if exists "wholesale_member" cascade;`);

    this.addSql(`drop table if exists "wholesale_settlement" cascade;`);

    this.addSql(`alter table if exists "wholesale_order" drop column if exists "imported", drop column if exists "sale_pct", drop column if exists "deposit_k";`);

    this.addSql(`alter table if exists "wholesale_partner" drop column if exists "sale_enabled", drop column if exists "deposit_k";`);
  }

}
