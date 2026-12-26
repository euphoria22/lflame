import { MedusaContainer } from "@medusajs/framework/types"
import { INSTALL_SQL, SNAPSHOT_SQL, TRIGGER_NAME } from "../../modules/product-texts/sql"
import { db } from "./write"

/** Установка истории, исходный снимок и ночная сверка (ТЗ, п. 9.12) */
export async function installHistory(c: MedusaContainer) {
  await db(c).transaction(async (t) => { for (const s of INSTALL_SQL) await t.raw(s) })
}

export const takeSnapshot = async (c: MedusaContainer) => (await db(c).raw(SNAPSHOT_SQL)).rowCount

export async function historyState(c: MedusaContainer): Promise<{ trigger: boolean; without: number; products: number }> {
  const { rows } = await db(c).raw(
    `select exists (select 1 from pg_trigger where tgname = ? and tgrelid = 'product'::regclass and tgenabled in ('O', 'A')) as trigger,
            (select count(*)::int from product where deleted_at is null) as products,
            (select count(*)::int from product p where p.deleted_at is null and not exists (select 1 from product_text_version v where v.product_id = p.id)) as without`,
    [TRIGGER_NAME]
  )
  return rows[0] as { trigger: boolean; without: number; products: number }
}

/**
 * Ночная сверка — контроль, а не основной способ записи: текст товара должен совпадать с последней версией.
 * Не совпал (триггер отключали, базу правили в обход) — расхождение дописывается в историю версией «check», товар не меняется.
 */
export async function reconcile(c: MedusaContainer): Promise<{ trigger: boolean; missed: string[]; added: number }> {
  const added = await takeSnapshot(c)
  const { rows } = await db(c).raw(
    `insert into product_text_version (id, product_id, before, after, fields, source, created_at, updated_at)
     select 'ptv_' || replace(gen_random_uuid()::text, '-', ''), p.id, l.after, t.a,
            (select array_agg(k order by k) from jsonb_object_keys(t.a || l.after) k where (t.a -> k) is distinct from (l.after -> k)), 'check', clock_timestamp(), clock_timestamp()
     from product p
     cross join lateral (select lf_product_texts(p.description, p.metadata) a) t
     cross join lateral (select v.after from product_text_version v where v.product_id = p.id order by v.created_at desc, v.id desc limit 1) l
     where p.deleted_at is null and t.a is distinct from l.after
     returning product_id`
  )
  return { trigger: (await historyState(c)).trigger, missed: rows.map((r) => String(r.product_id)), added }
}
