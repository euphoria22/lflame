import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// Порог бесплатной доставки в текстах страниц и статей: 12 000 → 20 000 ₽, как в настройках магазина.
// Меняются только фразы «бесплатно … от 12 000»: обычные цены в текстах остаются. Пробел — обычный или неразрывный.
// "" между словами в JSON — граница фрагмента текста, через неё замена не идёт
const RE = '(бесплатн[а-яё]*[^."\\\\]{0,60}от[ \u00a0\u202f])12([ \u00a0\u202f])000'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`UPDATE "pages" SET "content" = regexp_replace("content"::text, ${RE}, '\\120\\2000', 'gi')::jsonb WHERE "content"::text ~* ${RE}`)
  await db.execute(sql`UPDATE "posts" SET "content" = regexp_replace("content"::text, ${RE}, '\\120\\2000', 'gi')::jsonb WHERE "content"::text ~* ${RE}`)
  await db.execute(sql`UPDATE "_posts_v" SET "version_content" = regexp_replace("version_content"::text, ${RE}, '\\120\\2000', 'gi')::jsonb WHERE "version_content"::text ~* ${RE}`)
}

// Обратной замены нет: прежний порог в текстах был ошибкой
export async function down(_: MigrateDownArgs): Promise<void> {}
