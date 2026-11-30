import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261130184810 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_price_rule" add column if not exists "preorder" boolean not null default false;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_price_rule" drop column if exists "preorder";`);
  }

}
