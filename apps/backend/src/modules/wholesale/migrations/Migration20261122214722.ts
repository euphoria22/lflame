import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261122214722 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_partner" drop constraint if exists "wholesale_partner_email_unique";`);
    this.addSql(`alter table if exists "wholesale_order" drop constraint if exists "wholesale_order_number_unique";`);
    this.addSql(`create table if not exists "wholesale_config" ("id" text not null, "transfer_pct" real not null default 10, "no_cost_discount_pct" real not null default 30, "min_order" real not null default 0, "rounding" integer not null default 10, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "wholesale_config_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_wholesale_config_deleted_at" ON "wholesale_config" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "wholesale_order" ("id" text not null, "number" integer not null, "partner_id" text not null, "status" text check ("status" in ('new', 'approved', 'confirmed', 'paid', 'shipped', 'canceled')) not null default 'new', "payment" text check ("payment" in ('cash', 'transfer')) not null, "comment" text null, "manager_note" text null, "total" real not null default 0, "units" integer not null default 0, "ms_order_id" text null, "ms_updated" text null, "ms_error" text null, "history" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "wholesale_order_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_wholesale_order_number_unique" ON "wholesale_order" ("number") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_wholesale_order_partner_id" ON "wholesale_order" ("partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_wholesale_order_deleted_at" ON "wholesale_order" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "wholesale_order_item" ("id" text not null, "order_id" text not null, "variant_id" text null, "product_id" text null, "handle" text null, "title" text not null, "brand" text null, "size" text null, "sku" text null, "image" text null, "qty" integer not null, "price" real not null, "retail_price" real null, "ms_assortment" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "wholesale_order_item_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_wholesale_order_item_order_id" ON "wholesale_order_item" ("order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_wholesale_order_item_deleted_at" ON "wholesale_order_item" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "wholesale_partner" ("id" text not null, "email" text not null, "company" text not null, "inn" text null, "contact_name" text not null, "phone" text not null, "city" text not null, "links" text null, "about" text null, "status" text check ("status" in ('pending', 'approved', 'rejected', 'blocked')) not null default 'pending', "manager_note" text null, "approved_at" timestamptz null, "ms_counterparty_id" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "wholesale_partner_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_wholesale_partner_email_unique" ON "wholesale_partner" ("email") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_wholesale_partner_deleted_at" ON "wholesale_partner" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "wholesale_price_rule" ("id" text not null, "partner_id" text null, "brand" text null, "category" text null, "mode" text check ("mode" in ('markup_cost', 'discount_retail')) not null, "value" real not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "wholesale_price_rule_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_wholesale_price_rule_partner_id" ON "wholesale_price_rule" ("partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_wholesale_price_rule_deleted_at" ON "wholesale_price_rule" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "wholesale_config" cascade;`);

    this.addSql(`drop table if exists "wholesale_order" cascade;`);

    this.addSql(`drop table if exists "wholesale_order_item" cascade;`);

    this.addSql(`drop table if exists "wholesale_partner" cascade;`);

    this.addSql(`drop table if exists "wholesale_price_rule" cascade;`);
  }

}
