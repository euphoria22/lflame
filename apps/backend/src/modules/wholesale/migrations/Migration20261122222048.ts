import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261122222048 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "wholesale_hidden" ("id" text not null, "partner_id" text null, "kind" text check ("kind" in ('brand', 'category', 'product')) not null, "value" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "wholesale_hidden_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_wholesale_hidden_partner_id" ON "wholesale_hidden" ("partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_wholesale_hidden_deleted_at" ON "wholesale_hidden" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "wholesale_hidden" cascade;`);
  }

}
