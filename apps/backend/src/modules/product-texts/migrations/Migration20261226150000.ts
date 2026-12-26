import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** Исходные данные строки партии и отложенные варианты из устаревших вкладок (ТЗ, п. 9.12) */
export class Migration20261226150000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "product_text_batch_item" add column if not exists "facts" jsonb null;`);
    this.addSql(`create table if not exists "product_text_draft" ("id" text not null, "product_id" text not null, "field" text not null, "text" text not null, "base" text null, "actor_id" text not null, "actor_name" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "product_text_draft_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_product_text_draft_unique" ON "product_text_draft" ("product_id", "field", "actor_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "product_text_draft" cascade;`);
    this.addSql(`alter table if exists "product_text_batch_item" drop column if exists "facts";`);
  }
}
