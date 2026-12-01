import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261201001249 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_partner" add column if not exists "deposit_enabled" boolean not null default false;`);
    // У кого депозит уже работал (распродажа включена или есть движения) — оставляем включённым
    this.addSql(`update "wholesale_partner" set "deposit_enabled" = true where "sale_enabled" = true or exists (select 1 from "wholesale_deposit" d where d."partner_id" = "wholesale_partner"."id" and d."deleted_at" is null);`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_partner" drop column if exists "deposit_enabled";`);
  }

}
