import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261130152715 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_order" add column if not exists "deferred" boolean not null default false, add column if not exists "from_site" boolean not null default false, add column if not exists "shipped_at" timestamptz null, add column if not exists "settled_at" timestamptz null;`);

    this.addSql(`alter table if exists "wholesale_partner" add column if not exists "drop_auto" boolean not null default false, add column if not exists "drop_site_deferred" boolean not null default false;`);
    // Уже созданные дроп-заказы партнёров с отсрочкой — тоже с отсрочкой; дата отправки для отправленных — по последнему изменению
    this.addSql(`update "wholesale_order" set "deferred" = true where "kind" = 'dropship' and "partner_id" in (select "id" from "wholesale_partner" where "drop_payment" = 'deferred');`);
    this.addSql(`update "wholesale_order" set "shipped_at" = "updated_at" where "status" = 'shipped' and "shipped_at" is null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_order" drop column if exists "deferred", drop column if exists "from_site", drop column if exists "shipped_at", drop column if exists "settled_at";`);

    this.addSql(`alter table if exists "wholesale_partner" drop column if exists "drop_auto", drop column if exists "drop_site_deferred";`);
  }

}
