import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { randomUUID } from "crypto"
import { revalidateCatalog } from "../brands/admin"
import { changedKeys, isKey, LABELS, TextKey, Texts, textsOf } from "./fields"

/**
 * Запись текстов товара (ТЗ, п. 9.12). Строка товара блокируется, текст сверяется с ожидаемым, меняются только нужные поля,
 * версию истории пишет триггер в той же операции. Любой сбой отменяет всё сразу — товар остаётся прежним.
 */

export type Row = Record<string, unknown>
/** Операция базы (knex): только то, чем пользуемся */
export type Trx = { raw: (sql: string, bindings?: unknown[]) => Promise<{ rows: Row[]; rowCount: number }> }
export type Db = Trx & { transaction: <T>(fn: (t: Trx) => Promise<T>) => Promise<T> }
export const db = (c: MedusaContainer) => c.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Db

export type Actor = { id: string; name: string }

/** Товар не трогаем: причина — для отчёта. Это не сбой */
export class Skip extends Error {
  /** Что показать рядом с причиной: расхождение данных, чужой текст */
  constructor(message: string, readonly data: Record<string, unknown> = {}) { super(message) }
}
/** Изменились исходные данные: согласованный текст устарел, строке нужна повторная проверка */
export class Recheck extends Skip {}
/** Товар временно занят: ничего не решено, действие можно повторить */
export class Busy extends Skip {}

/**
 * Одна запись текста товара за раз: карточка, массовая правка, партия и откат ждут друг друга, проверка и сама запись не разрываются.
 * Ключи по порядку — двое не ждут друг друга по кругу.
 * expire: сервер упал посреди записи — замок в Redis снимется сам раньше, чем кончится ожидание (timeout); у живой операции он продлевается
 */
export async function locked<T>(c: MedusaContainer, ids: string[], job: () => Promise<T>): Promise<T> {
  const keys = [...new Set(ids)].sort().map((id) => `product-text:${id}`)
  try { return await c.resolve(Modules.LOCKING).execute(keys, job, { timeout: 15, expire: 10 }) }
  catch (e) { throw /Timed-out acquiring lock/i.test((e as Error).message) ? new Busy("Товар занят другой операцией — повторите") : e }
}

export type Write = {
  productId: string
  /** Что записать; ключа нет в target, но он есть в keys — поле у товара удаляется */
  target: Texts
  keys: readonly TextKey[]
  /** Текст, поверх которого готовили правку: сейчас другой — Skip */
  expect: Texts
  conflict: string
  source: "batch" | "publish" | "rollback" | "card"
  actor: Actor
  batchId?: string | null
  restoredFrom?: string | null
}

export async function lockProduct(t: Trx, id: string) {
  await t.raw("set local lock_timeout = '10s'")
  const { rows } = await t.raw("select id, title, description, metadata, deleted_at from product where id = ? for update", [id])
  const p = rows[0] as { id: string; title: string; description: string | null; metadata: Record<string, unknown> | null; deleted_at: unknown } | undefined
  if (!p || p.deleted_at) throw new Skip("Товар удалён")
  return p
}

/** id новой версии; null — менять нечего, товар и история не тронуты */
export async function writeTexts(t: Trx, w: Write): Promise<string | null> {
  const p = await lockProduct(t, w.productId)
  const now = textsOf(p)
  const other = changedKeys(now, w.expect, w.keys)
  if (other.length) throw new Skip(`${w.conflict}: ${other.map((k) => LABELS[k].toLowerCase()).join(", ")}`)
  const keys = changedKeys(now, w.target, w.keys)
  if (!keys.length) return null

  const id = `ptv_${randomUUID().replace(/-/g, "")}`
  await t.raw(
    `select set_config('lflame.text_version', ?, true), set_config('lflame.text_source', ?, true), set_config('lflame.text_actor', ?, true),
            set_config('lflame.text_actor_name', ?, true), set_config('lflame.text_batch', ?, true), set_config('lflame.text_restored', ?, true)`,
    [id, w.source, w.actor.id, w.actor.name, w.batchId ?? "", w.restoredFrom ?? ""]
  )
  // Из metadata трогаем только свои ключи: флажки, даты предзаказа и прочее берутся из заблокированной строки как есть
  const meta = keys.filter((k) => k !== "description")
  const drop = meta.filter((k) => !(k in w.target))
  const put = Object.fromEntries(meta.filter((k) => k in w.target).map((k) => [k, w.target[k] ?? null]))
  const set = ["updated_at = now()"], bind: unknown[] = []
  if (keys.includes("description")) { set.push("description = ?"); bind.push(w.target.description ?? null) }
  if (meta.length) { set.push("metadata = (coalesce(metadata, '{}'::jsonb) - ?::text[]) || ?::jsonb"); bind.push(drop, JSON.stringify(put)) }
  await t.raw(`update product set ${set.join(", ")} where id = ?`, [...bind, w.productId])

  // Триггера нет или он отключён — правка без истории недопустима
  const { rows } = await t.raw("select fields from product_text_version where id = ? and product_id = ?", [id, w.productId])
  if (!rows.length) throw new Error("История не записалась — товар не изменён")
  await t.raw("select set_config('lflame.text_version', '', true)")
  return id
}

export type Version = {
  id: string; product_id: string; before: Texts | null; after: Texts; fields: TextKey[]; source: string
  actor_id: string | null; actor_name: string | null; batch_id: string | null; restored_from: string | null; created_at: string | Date
}

export async function getVersion(t: Trx, id: string): Promise<Version | null> {
  const { rows } = await t.raw("select * from product_text_version where id = ?", [id])
  return rows[0] ? ({ ...rows[0], fields: (rows[0].fields as string[]).filter(isKey) } as unknown as Version) : null
}

/** После записи: событие товара (поиск, выгрузка опта) и сброс кэша витрины. Ошибка здесь текст не отменяет */
export async function announce(c: MedusaContainer, ids: string[]) {
  if (!ids.length) return
  try {
    await c.resolve(Modules.EVENT_BUS).emit(ids.map((id) => ({ name: "product.updated", data: { id } })))
    await revalidateCatalog()
  } catch (e) {
    c.resolve(ContainerRegistrationKeys.LOGGER).warn(`Тексты товаров: сайт не оповещён — ${(e as Error).message}`)
  }
}
