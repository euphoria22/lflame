import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** Страна визита по IP — для отчёта «Страны» в статистике посещаемости (сам IP не хранится) */
export class Migration20261212090000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "site_session" add column if not exists "country" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "site_session" drop column if exists "country";`);
  }

}
