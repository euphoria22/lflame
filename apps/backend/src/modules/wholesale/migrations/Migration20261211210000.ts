import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** Распродажа со своей ценой и план распродажи за месяц (множитель депозита) */
export class Migration20261211210000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_partner" add column if not exists "deposit_high_from" real null, add column if not exists "deposit_k_high" real null, add column if not exists "sale_own_enabled" boolean not null default false;`);
    this.addSql(`alter table if exists "wholesale_order" add column if not exists "sale_own" boolean not null default false;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_partner" drop column if exists "deposit_high_from", drop column if exists "deposit_k_high", drop column if exists "sale_own_enabled";`);
    this.addSql(`alter table if exists "wholesale_order" drop column if exists "sale_own";`);
  }
}
