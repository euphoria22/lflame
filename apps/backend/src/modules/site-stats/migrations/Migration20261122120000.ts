import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261122120000 extends Migration {

  override async up(): Promise<void> {
    const base = `"created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null`;

    this.addSql(`create table if not exists "site_session" ("id" text not null, "sid" text not null, "visitor_id" text not null, "day" text not null, "started_at" timestamptz not null, "last_at" timestamptz not null, "source" text not null, "channel" text not null, "utm_campaign" text null, "referrer" text null, "landing" text not null, "device" text not null, "os" text null, "browser" text null, "pageviews" integer not null default 0, "product_views" integer not null default 0, "carts" integer not null default 0, "checkout" boolean not null default false, "order_display_id" integer null, ${base}, constraint "site_session_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_site_session_sid_unique" ON "site_session" ("sid");`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_site_session_visitor_id" ON "site_session" ("visitor_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_site_session_day" ON "site_session" ("day") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_site_session_deleted_at" ON "site_session" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "site_page_daily" ("id" text not null, "day" text not null, "path" text not null, "views" integer not null default 0, "entries" integer not null default 0, ${base}, constraint "site_page_daily_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_site_page_daily_key" ON "site_page_daily" ("day", "path");`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_site_page_daily_day" ON "site_page_daily" ("day") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_site_page_daily_deleted_at" ON "site_page_daily" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "site_product_daily" ("id" text not null, "day" text not null, "handle" text not null, "views" integer not null default 0, "carts" integer not null default 0, ${base}, constraint "site_product_daily_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_site_product_daily_key" ON "site_product_daily" ("day", "handle");`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_site_product_daily_day" ON "site_product_daily" ("day") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_site_product_daily_deleted_at" ON "site_product_daily" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "site_search_daily" ("id" text not null, "day" text not null, "query" text not null, "count" integer not null default 0, ${base}, constraint "site_search_daily_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_site_search_daily_key" ON "site_search_daily" ("day", "query");`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_site_search_daily_day" ON "site_search_daily" ("day") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_site_search_daily_deleted_at" ON "site_search_daily" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "site_session" cascade;`);
    this.addSql(`drop table if exists "site_page_daily" cascade;`);
    this.addSql(`drop table if exists "site_product_daily" cascade;`);
    this.addSql(`drop table if exists "site_search_daily" cascade;`);
  }

}
