import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** Себестоимость по размерам (variant_costs) */
export class Migration20261130193751 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "sort_card_data" add column if not exists "variant_costs" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "sort_card_data" drop column if exists "variant_costs";`);
  }

}
