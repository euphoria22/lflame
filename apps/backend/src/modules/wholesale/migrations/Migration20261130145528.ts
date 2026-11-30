import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261130145528 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_order" add column if not exists "returned_total" real not null default 0, add column if not exists "refunded_at" timestamptz null;`);

    this.addSql(`alter table if exists "wholesale_order_item" add column if not exists "returned_qty" integer not null default 0;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_order" drop column if exists "returned_total", drop column if exists "refunded_at";`);

    this.addSql(`alter table if exists "wholesale_order_item" drop column if exists "returned_qty";`);
  }

}
