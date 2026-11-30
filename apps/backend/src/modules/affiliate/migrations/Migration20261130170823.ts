import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261130170823 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "affiliate_partner" drop constraint if exists "affiliate_partner_promo_code_unique";`);
    this.addSql(`alter table if exists "affiliate_partner" drop constraint if exists "affiliate_partner_code_unique";`);
    this.addSql(`alter table if exists "affiliate_partner" drop constraint if exists "affiliate_partner_email_unique";`);
    this.addSql(`alter table if exists "affiliate_commission" drop constraint if exists "affiliate_commission_order_id_unique";`);
    this.addSql(`alter table if exists "affiliate_click" drop constraint if exists "affiliate_click_partner_id_day_sub_unique";`);
    this.addSql(`create table if not exists "affiliate_click" ("id" text not null, "partner_id" text not null, "day" text not null, "sub" text not null default '', "clicks" integer not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "affiliate_click_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_affiliate_click_deleted_at" ON "affiliate_click" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_affiliate_click_partner_id_day_sub_unique" ON "affiliate_click" ("partner_id", "day", "sub") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "affiliate_commission" ("id" text not null, "partner_id" text not null, "order_id" text not null, "order_number" integer not null, "source" text check ("source" in ('link', 'promo')) not null, "sub" text null, "goods" real not null, "outlet_goods" real not null default 0, "rate" real not null, "outlet_rate" real not null, "amount" real not null, "status" text check ("status" in ('pending', 'confirmed', 'paid', 'canceled')) not null default 'pending', "delivered_at" timestamptz null, "confirmed_at" timestamptz null, "payout_id" text null, "note" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "affiliate_commission_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_affiliate_commission_partner_id" ON "affiliate_commission" ("partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_affiliate_commission_order_id_unique" ON "affiliate_commission" ("order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_affiliate_commission_deleted_at" ON "affiliate_commission" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "affiliate_partner" ("id" text not null, "email" text not null, "name" text not null, "phone" text null, "links" text null, "about" text null, "status" text check ("status" in ('pending', 'approved', 'rejected', 'blocked')) not null default 'pending', "code" text not null, "promo_code" text null, "rate" real null, "outlet_rate" real null, "payout_details" text null, "manager_note" text null, "approved_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "affiliate_partner_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_affiliate_partner_email_unique" ON "affiliate_partner" ("email") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_affiliate_partner_code_unique" ON "affiliate_partner" ("code") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_affiliate_partner_promo_code_unique" ON "affiliate_partner" ("promo_code") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_affiliate_partner_deleted_at" ON "affiliate_partner" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "affiliate_payout" ("id" text not null, "partner_id" text not null, "amount" real not null, "status" text check ("status" in ('requested', 'paid', 'canceled')) not null default 'requested', "details" text null, "note" text null, "paid_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "affiliate_payout_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_affiliate_payout_partner_id" ON "affiliate_payout" ("partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_affiliate_payout_deleted_at" ON "affiliate_payout" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "affiliate_click" cascade;`);

    this.addSql(`drop table if exists "affiliate_commission" cascade;`);

    this.addSql(`drop table if exists "affiliate_partner" cascade;`);

    this.addSql(`drop table if exists "affiliate_payout" cascade;`);
  }

}
