import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261220120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists "job_application" ("id" text not null, "vacancy" text not null, "name" text not null, "age" integer not null, "phone" text not null, "telegram" text not null, "answers" jsonb not null, "resume_name" text null, "status" text not null default 'new', "status_at" timestamptz null, "note" text null, "handled_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "job_application_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_job_application_vacancy" ON "job_application" ("vacancy") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_job_application_status" ON "job_application" ("status") WHERE deleted_at IS NULL;`);
    this.addSql(`create table if not exists "job_resume" ("id" text not null, "application_id" text not null, "name" text not null, "mime" text not null, "size" integer not null, "data" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "job_resume_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_job_resume_application_id" ON "job_resume" ("application_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_job_resume_deleted_at" ON "job_resume" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_job_application_deleted_at" ON "job_application" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "job_resume" cascade;`);
    this.addSql(`drop table if exists "job_application" cascade;`);
  }
}
