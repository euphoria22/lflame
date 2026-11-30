import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261130184101 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_order" add column if not exists "fake" boolean not null default false;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "wholesale_order" drop column if exists "fake";`);
  }

}
