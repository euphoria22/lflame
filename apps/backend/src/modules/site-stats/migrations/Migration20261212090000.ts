import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Страна визита по IP — для отчёта «Страны» в статистике посещаемости (сам IP не хранится).
 * Заодно прежние визиты под новые названия источников: «Facebook (реклама)» с большой буквы, переходы из ChatGPT — канал «Нейросети».
 */
export class Migration20261212090000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "site_session" add column if not exists "country" text null;`);
    this.addSql(`update "site_session" set "source" = 'Facebook (реклама)' where "source" = 'facebook (реклама)';`);
    this.addSql(`update "site_session" set "source" = 'ChatGPT', "channel" = 'ai' where "source" in ('chatgpt.com', 'chat.openai.com', 'chatgpt.com (реклама)') or ("channel" = 'referral' and "source" = 'chatgpt.com');`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "site_session" drop column if exists "country";`);
  }

}
