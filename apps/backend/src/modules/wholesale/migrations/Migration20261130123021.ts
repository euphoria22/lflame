import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261130123021 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "wholesale_label" ("id" text not null, "order_id" text not null, "name" text not null, "mime" text not null, "data" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "wholesale_label_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_wholesale_label_order_id" ON "wholesale_label" ("order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_wholesale_label_deleted_at" ON "wholesale_label" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "wholesale_order" add column if not exists "kind" text check ("kind" in ('wholesale', 'dropship')) not null default 'wholesale', add column if not exists "recipient" jsonb null, add column if not exists "shipping" text check ("shipping" in ('own', 'cdek')) null, add column if not exists "partner_ref" text null, add column if not exists "delivery_cost" real not null default 0, add column if not exists "track_number" text null, add column if not exists "cdek_uuid" text null, add column if not exists "paid_at" timestamptz null, add column if not exists "due_at" timestamptz null;`);

    this.addSql(`alter table if exists "wholesale_partner" add column if not exists "dropship" boolean not null default false, add column if not exists "drop_payment" text check ("drop_payment" in ('prepay', 'deferred')) not null default 'prepay', add column if not exists "drop_days" integer not null default 7, add column if not exists "drop_limit" real null, add column if not exists "drop_cdek" boolean not null default false, add column if not exists "drop_sender" text null, add column if not exists "ms_channel" text null, add column if not exists "feed_token" text null;`);

    this.addSql(`alter table if exists "wholesale_price_rule" add column if not exists "scope" text check ("scope" in ('wholesale', 'dropship')) null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "wholesale_label" cascade;`);

    this.addSql(`alter table if exists "wholesale_order" drop column if exists "kind", drop column if exists "recipient", drop column if exists "shipping", drop column if exists "partner_ref", drop column if exists "delivery_cost", drop column if exists "track_number", drop column if exists "cdek_uuid", drop column if exists "paid_at", drop column if exists "due_at";`);

    this.addSql(`alter table if exists "wholesale_partner" drop column if exists "dropship", drop column if exists "drop_payment", drop column if exists "drop_days", drop column if exists "drop_limit", drop column if exists "drop_cdek", drop column if exists "drop_sender", drop column if exists "ms_channel", drop column if exists "feed_token";`);

    this.addSql(`alter table if exists "wholesale_price_rule" drop column if exists "scope";`);
  }

}
