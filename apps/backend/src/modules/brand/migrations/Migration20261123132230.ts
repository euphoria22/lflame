import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261123132230 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "brand" add column if not exists "name_ru" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "brand" drop column if exists "name_ru";`);
  }

}
