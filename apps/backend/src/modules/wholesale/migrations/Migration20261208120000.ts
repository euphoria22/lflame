import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261208120000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_order" add column if not exists "carrier" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_order" drop column if exists "carrier";`);
  }

}
