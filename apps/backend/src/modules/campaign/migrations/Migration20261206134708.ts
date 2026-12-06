import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261206134708 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "sale_campaign" ("id" text not null, "name" text not null, "status" text check ("status" in ('scheduled', 'active', 'ended')) not null default 'active', "starts_at" timestamptz null, "settings" jsonb null, "ends_at" timestamptz null, "ended_at" timestamptz null, "stats" jsonb null, "source" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "sale_campaign_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_sale_campaign_deleted_at" ON "sale_campaign" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "sale_campaign_item" ("id" text not null, "campaign_id" text not null, "variant_id" text not null, "product_id" text not null, "title" text not null, "old_price" real not null, "old_compare_at" real null, "new_price" real not null, "new_compare_at" real null, "promo_price" real null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "sale_campaign_item_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_sale_campaign_item_campaign_id" ON "sale_campaign_item" ("campaign_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_sale_campaign_item_variant_id" ON "sale_campaign_item" ("variant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_sale_campaign_item_deleted_at" ON "sale_campaign_item" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "sale_campaign" cascade;`);

    this.addSql(`drop table if exists "sale_campaign_item" cascade;`);
  }

}
