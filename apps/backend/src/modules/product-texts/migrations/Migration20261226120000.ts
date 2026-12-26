import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** Таблицы истории текстов. Триггер ставит migration-scripts/product-text-history-2026-12.ts: таблица товаров к этому моменту точно есть */
export class Migration20261226120000 extends Migration {
  override async up(): Promise<void> {
    const dates = `"created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null`;
    this.addSql(`create table if not exists "product_text_version" ("id" text not null, "product_id" text not null, "before" jsonb null, "after" jsonb not null, "fields" text[] not null, "source" text not null, "actor_id" text null, "actor_name" text null, "batch_id" text null, "restored_from" text null, ${dates}, constraint "product_text_version_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_text_version_product_id" ON "product_text_version" ("product_id", "created_at" DESC) WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_text_version_batch_id" ON "product_text_version" ("batch_id") WHERE deleted_at IS NULL;`);
    this.addSql(`create table if not exists "product_text_batch" ("id" text not null, "name" text not null, "revision" integer not null default 1, "approved_revision" integer null, "approved_by" text null, "approved_at" timestamptz null, "created_by" text null, ${dates}, constraint "product_text_batch_pkey" primary key ("id"));`);
    this.addSql(`create table if not exists "product_text_batch_item" ("id" text not null, "batch_id" text not null, "product_id" text not null, "position" integer not null, "expected" text null, "next" text not null, "approved_next" text null, "status" text not null default 'pending', "reason" text null, "version_id" text null, "revert_version_id" text null, ${dates}, constraint "product_text_batch_item_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_product_text_batch_item_unique" ON "product_text_batch_item" ("batch_id", "product_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_text_batch_item_product_id" ON "product_text_batch_item" ("product_id") WHERE deleted_at IS NULL;`);
    this.addSql(`create table if not exists "product_text_review" ("id" text not null, "product_id" text not null, "description" text not null, "facts" jsonb not null, "reviewed_by" text null, "reviewed_at" timestamptz not null, ${dates}, constraint "product_text_review_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_product_text_review_product_id_unique" ON "product_text_review" ("product_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`do $$ begin if to_regclass('product') is not null then drop trigger if exists lf_product_text_history on product; end if; end $$;`);
    this.addSql(`drop function if exists lf_product_text_history();`);
    this.addSql(`drop function if exists lf_product_texts(text, jsonb);`);
    for (const t of ["version", "batch", "batch_item", "review"]) this.addSql(`drop table if exists "product_text_${t}" cascade;`);
  }
}
