import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261209100000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "wholesale_terms_template" ("id" text not null, "name" text not null, "is_default" boolean not null default false, "rules" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "wholesale_terms_template_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_wholesale_terms_template_deleted_at" ON "wholesale_terms_template" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`alter table if exists "wholesale_partner" add column if not exists "terms_template_id" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "wholesale_terms_template" cascade;`);
    this.addSql(`alter table if exists "wholesale_partner" drop column if exists "terms_template_id";`);
  }

}
