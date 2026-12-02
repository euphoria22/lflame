import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261202081409 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_order" add column if not exists "custom_pct" real null, add column if not exists "custom_mode" text check ("custom_mode" in ('commission', 'discount')) null, add column if not exists "custom_deposit" boolean not null default false;`);

    this.addSql(`alter table if exists "wholesale_partner" add column if not exists "custom_price_enabled" boolean not null default false, add column if not exists "custom_price_mode" text check ("custom_price_mode" in ('commission', 'discount')) not null default 'commission';`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_order" drop column if exists "custom_pct", drop column if exists "custom_mode", drop column if exists "custom_deposit";`);

    this.addSql(`alter table if exists "wholesale_partner" drop column if exists "custom_price_enabled", drop column if exists "custom_price_mode";`);
  }

}
