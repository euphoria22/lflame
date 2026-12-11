import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Распродажа в депозит по товарам (ТЗ, п. 9.10): в одном заказе — товары распродажи (в депозит) и обычные (с заработком).
 * Старые заказы распродажи с депозитом: все их товары — в депозит, как и считалось раньше.
 * sale_own_promo — «цена на сайте» для распродажи с секретным промокодом активной распродажи («Акции → Распродажа»), по умолчанию да.
 */
export class Migration20261211230000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_order_item" add column if not exists "deposit" boolean not null default false;`);
    this.addSql(`alter table if exists "wholesale_partner" add column if not exists "sale_own_promo" boolean not null default true;`);
    this.addSql(`update "wholesale_order_item" set "deposit" = true where "order_id" in (select "id" from "wholesale_order" where "sale_own" = true and coalesce("deposit_k", 0) > 0);`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_order_item" drop column if exists "deposit";`);
    this.addSql(`alter table if exists "wholesale_partner" drop column if exists "sale_own_promo";`);
  }
}
