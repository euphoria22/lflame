import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261130183633 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_label" add column if not exists "kind" text check ("kind" in ('label', 'receipt')) not null default 'label', add column if not exists "by" text check ("by" in ('partner', 'shop')) not null default 'partner';`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_label" drop column if exists "kind", drop column if exists "by";`);
  }

}
