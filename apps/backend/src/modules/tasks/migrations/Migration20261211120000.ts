import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261211120000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "staff_task" ("id" text not null, "kind" text check ("kind" in ('stock_out', 'stock_back', 'recurring', 'manual')) not null, "key" text not null, "date" text not null, "title" text not null, "note" text null, "assignee" text null, "checks" jsonb not null, "data" jsonb null, "status" text check ("status" in ('open', 'done', 'canceled')) not null default 'open', "done_by" text null, "done_at" timestamptz null, "created_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "staff_task_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_staff_task_key_unique" ON "staff_task" ("key") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_staff_task_date" ON "staff_task" ("date") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_staff_task_deleted_at" ON "staff_task" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`create table if not exists "tasks_doc" ("id" text not null, "key" text not null, "data" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "tasks_doc_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_tasks_doc_key_unique" ON "tasks_doc" ("key") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_tasks_doc_deleted_at" ON "tasks_doc" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "staff_task" cascade;`);
    this.addSql(`drop table if exists "tasks_doc" cascade;`);
  }

}
