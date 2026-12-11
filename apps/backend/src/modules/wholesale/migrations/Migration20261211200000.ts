import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** Время резерва заказа партнёра в МойСклад — чтобы не продать одну штуку дважды до сверки остатков */
export class Migration20261211200000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_order" add column if not exists "ms_reserved_at" timestamptz null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_order" drop column if exists "ms_reserved_at";`);
  }
}
