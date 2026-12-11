import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261211170000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists "segment_doc" ("id" text not null, "key" text not null, "data" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "segment_doc_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_segment_doc_key_unique" ON "segment_doc" ("key") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_segment_doc_deleted_at" ON "segment_doc" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "segment_doc" cascade;`);
  }
}
