import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Депозит — только у партнёров с «Распродажей в депозит» или с движениями по депозиту (ТЗ, п. 9.10).
 * Раньше депозит включался всем с «Распродажей −%» — партнёры видели пустую строку «Депозит».
 */
export class Migration20261211220000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`update "wholesale_partner" set "deposit_enabled" = false where "deposit_enabled" = true and "sale_own_enabled" = false and not exists (select 1 from "wholesale_deposit" d where d."partner_id" = "wholesale_partner"."id" and d."deleted_at" is null);`);
  }

  override async down(): Promise<void> {
    // Назад не возвращаем: прежнее значение было ошибочным
  }
}
