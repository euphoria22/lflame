import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// Страница «О магазине» (globals/about.ts): главное фото, вступление, история по годам, оценки на картах, отзывы, фото интерьера
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  CREATE TYPE "public"."enum_about_reviews_source" AS ENUM('vk', 'yandex', '2gis');
  CREATE TABLE IF NOT EXISTS "about_timeline" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"year" varchar NOT NULL,
  	"title" varchar NOT NULL,
  	"text" varchar
  );

  CREATE TABLE IF NOT EXISTS "about_reviews" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"text" varchar NOT NULL,
  	"name" varchar,
  	"source" "enum_about_reviews_source" DEFAULT 'vk',
  	"date" timestamp(3) with time zone
  );

  CREATE TABLE IF NOT EXISTS "about_gallery" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"image_id" integer NOT NULL,
  	"caption" varchar
  );

  CREATE TABLE IF NOT EXISTS "about" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"hero_id" integer,
  	"lead" varchar,
  	"yandex_rating" numeric,
  	"yandex_count" numeric,
  	"yandex_url" varchar DEFAULT 'https://yandex.ru/maps/66/omsk/house/partizanskaya_ulitsa_5a_8/Y0oYdQFjTEIAQFtufXV5dXtnbQ==/',
  	"gis_rating" numeric,
  	"gis_count" numeric,
  	"gis_url" varchar DEFAULT 'https://2gis.ru/omsk/firm/70000001092470721',
  	"updated_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone
  );

  ALTER TABLE "about_timeline" ADD CONSTRAINT "about_timeline_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."about"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "about_reviews" ADD CONSTRAINT "about_reviews_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."about"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "about_gallery" ADD CONSTRAINT "about_gallery_image_id_media_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "about_gallery" ADD CONSTRAINT "about_gallery_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."about"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "about" ADD CONSTRAINT "about_hero_id_media_id_fk" FOREIGN KEY ("hero_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX IF NOT EXISTS "about_timeline_order_idx" ON "about_timeline" USING btree ("_order");
  CREATE INDEX IF NOT EXISTS "about_timeline_parent_id_idx" ON "about_timeline" USING btree ("_parent_id");
  CREATE INDEX IF NOT EXISTS "about_reviews_order_idx" ON "about_reviews" USING btree ("_order");
  CREATE INDEX IF NOT EXISTS "about_reviews_parent_id_idx" ON "about_reviews" USING btree ("_parent_id");
  CREATE INDEX IF NOT EXISTS "about_gallery_order_idx" ON "about_gallery" USING btree ("_order");
  CREATE INDEX IF NOT EXISTS "about_gallery_parent_id_idx" ON "about_gallery" USING btree ("_parent_id");
  CREATE INDEX IF NOT EXISTS "about_gallery_image_idx" ON "about_gallery" USING btree ("image_id");
  CREATE INDEX IF NOT EXISTS "about_hero_idx" ON "about" USING btree ("hero_id");`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  DROP TABLE "about_timeline" CASCADE;
  DROP TABLE "about_reviews" CASCADE;
  DROP TABLE "about_gallery" CASCADE;
  DROP TABLE "about" CASCADE;
  DROP TYPE "public"."enum_about_reviews_source";`)
}
