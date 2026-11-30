import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261130162108 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_order" add column if not exists "no_commission" boolean not null default false;`);

    this.addSql(`alter table if exists "wholesale_partner" add column if not exists "site_no_commission" boolean not null default false;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_order" drop column if exists "no_commission";`);

    this.addSql(`alter table if exists "wholesale_partner" drop column if exists "site_no_commission";`);
  }

}
