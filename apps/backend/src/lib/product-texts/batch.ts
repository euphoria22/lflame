import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { randomUUID } from "crypto"
import { historyState } from "./check"
import { cleanDescription } from "./fields"
import { loadFacts, reviewApplied } from "./product"
import { Actor, announce, db, getVersion, Skip, Trx, writeTexts } from "./write"

/**
 * Партии описаний (ТЗ, п. 9.12): черновик → согласование владельцем → публикация → откат.
 * Каждый товар — отдельная операция базы: сбой на одном не трогает остальные, повторный запуск продолжает с незаконченных,
 * повторное нажатие ничего не меняет. Строка партии блокируется первой — два одновременных запуска не запишут товар дважды.
 */

const id = (p: string) => `${p}_${randomUUID().replace(/-/g, "")}`
const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim()
export const MAX_ITEMS = 500

export type ItemStatus = "pending" | "applied" | "skipped" | "error" | "reverted"
export type Item = {
  id: string; batch_id: string; product_id: string; position: number; expected: string | null; next: string; approved_next: string | null
  status: ItemStatus; reason: string | null; version_id: string | null; revert_version_id: string | null; title?: string; handle?: string; current?: string | null
}
export type Batch = { id: string; name: string; revision: number; approved_revision: number | null; approved_by: string | null; approved_at: string | null; created_at: string }
export type Line = { id: string; title: string; result: "applied" | "reverted" | "skipped" | "error" | "untouched"; reason: string | null }
/** Отчёт запуска: что записано, что пропущено и почему, где ошибка, что уже было готово раньше */
export type Report = { applied: Line[]; skipped: Line[]; errors: Line[]; untouched: Line[] }

const asReport = (lines: Line[]): Report => ({
  applied: lines.filter((l) => l.result === "applied" || l.result === "reverted"), skipped: lines.filter((l) => l.result === "skipped"),
  errors: lines.filter((l) => l.result === "error"), untouched: lines.filter((l) => l.result === "untouched"),
})

/** Строка изменилась после согласования — показать владельцу снова */
export const needsApproval = (i: Pick<Item, "status" | "next" | "approved_next">) => i.status === "pending" && i.next !== i.approved_next

export async function createBatch(c: MedusaContainer, a: { name: unknown; items: unknown; actor: Actor }) {
  const name = String(a.name ?? "").trim().slice(0, 120)
  if (!name) throw new Error("У партии нет названия")
  const raw = Array.isArray(a.items) ? (a.items as Record<string, unknown>[]) : []
  if (!raw.length) throw new Error("В партии нет товаров")
  if (raw.length > MAX_ITEMS) throw new Error(`В партии не больше ${MAX_ITEMS} товаров`)
  const items = raw.map((r, n) => {
    const key = String(r.handle ?? r.id ?? "").trim()
    try { return { key, next: cleanDescription(r.next), old: typeof r.old === "string" ? r.old : null } }
    catch (e) { throw new Error(`Строка ${n + 1}${key ? ` (${key})` : ""}: ${(e as Error).message}`) }
  })
  const { rows } = await db(c).raw("select id, handle, description from product where deleted_at is null and (handle = any(?::text[]) or id = any(?::text[]))", [items.map((i) => i.key), items.map((i) => i.key)])
  const by = new Map(rows.flatMap((r) => [[r.handle as string, r], [r.id as string, r]]))
  const missing = items.filter((i) => !by.has(i.key))
  if (missing.length) throw new Error(`Товары не найдены: ${missing.map((i) => i.key || "без адреса").join(", ")}`)
  const ids = items.map((i) => by.get(i.key)!.id as string)
  if (new Set(ids).size !== ids.length) throw new Error("Один товар указан дважды")
  const batchId = id("ptb")
  await db(c).transaction(async (t) => {
    await t.raw("insert into product_text_batch (id, name, created_by) values (?, ?, ?)", [batchId, name, a.actor.name])
    for (const [n, i] of items.entries()) {
      const p = by.get(i.key)!, cur = (p.description as string | null) ?? null
      // Партию готовили по другому тексту: публиковать поверх нельзя, пока владелец не посмотрит
      const stale = i.old !== null && norm(i.old) !== norm(cur)
      await t.raw("insert into product_text_batch_item (id, batch_id, product_id, position, expected, next, status, reason) values (?, ?, ?, ?, ?, ?, ?, ?)",
        [id("pti"), batchId, p.id, n + 1, cur, i.next, stale ? "skipped" : "pending", stale ? "Описание изменили после подготовки партии" : null])
    }
  })
  return getBatch(c, batchId)
}

const itemsOf = async (t: Trx, batchId: string) => (await t.raw(
  `select i.*, p.title, p.handle, p.description as current from product_text_batch_item i left join product p on p.id = i.product_id
   where i.batch_id = ? and i.deleted_at is null order by i.position`, [batchId])).rows as unknown as Item[]

export async function getBatch(c: MedusaContainer, batchId: string) {
  const { rows } = await db(c).raw("select * from product_text_batch where id = ? and deleted_at is null", [batchId])
  if (!rows[0]) throw new Skip("Партия не найдена")
  const items = await itemsOf(db(c), batchId)
  return { ...(rows[0] as unknown as Batch), items: items.map((i) => ({ ...i, needs_approval: needsApproval(i) })) }
}

export async function listBatches(c: MedusaContainer) {
  const { rows } = await db(c).raw(
    `select b.*, coalesce(s.n, '{}'::jsonb) as counts from product_text_batch b
     left join lateral (select jsonb_object_agg(status, n) n from (select status, count(*)::int n from product_text_batch_item i where i.batch_id = b.id and i.deleted_at is null group by status) x) s on true
     where b.deleted_at is null order by b.created_at desc limit 200`)
  return rows as unknown as (Batch & { counts: Partial<Record<ItemStatus, number>> })[]
}

/** Правка строки: ожидаемым становится текст, который сейчас на сайте; согласование этой строки снимается */
export async function editItem(c: MedusaContainer, a: { batchId: string; itemId: string; next: unknown; seen: unknown }) {
  const next = cleanDescription(a.next)
  await db(c).transaction(async (t) => {
    const b = await t.raw("select id from product_text_batch where id = ? and deleted_at is null for update", [a.batchId])
    const i = await t.raw("select * from product_text_batch_item where id = ? and batch_id = ? for update", [a.itemId, a.batchId])
    if (!b.rows[0] || !i.rows[0]) throw new Skip("Строка не найдена")
    if (i.rows[0].status === "applied") throw new Skip("Описание уже на сайте. Сначала верните прежнее")
    const p = await t.raw("select description from product where id = ? and deleted_at is null", [i.rows[0].product_id])
    if (!p.rows[0]) throw new Skip("Товар удалён")
    // Владелец правит, глядя на текст с сайта: он уже другой — пусть посмотрит снова
    if (a.seen !== undefined && (a.seen ?? null) !== ((p.rows[0].description as string | null) ?? null)) throw new Skip("Описание на сайте изменилось. Обновите страницу")
    await t.raw("update product_text_batch_item set next = ?, expected = ?, approved_next = null, status = 'pending', reason = null, updated_at = now() where id = ?", [next, p.rows[0].description ?? null, a.itemId])
    await t.raw("update product_text_batch set revision = revision + 1, updated_at = now() where id = ?", [a.batchId])
  })
  return getBatch(c, a.batchId)
}

export async function approveBatch(c: MedusaContainer, a: { batchId: string; revision: unknown; actor: Actor }) {
  await db(c).transaction(async (t) => {
    const { rows } = await t.raw("select revision from product_text_batch where id = ? and deleted_at is null for update", [a.batchId])
    if (!rows[0]) throw new Skip("Партия не найдена")
    if (rows[0].revision !== a.revision) throw new Skip("Партия изменилась, пока вы её смотрели. Обновите страницу и проверьте изменённые строки")
    await t.raw("update product_text_batch_item set approved_next = next, updated_at = now() where batch_id = ? and status = 'pending'", [a.batchId])
    await t.raw("update product_text_batch set approved_revision = revision, approved_by = ?, approved_at = now(), updated_at = now() where id = ?", [a.actor.name, a.batchId])
  })
  return getBatch(c, a.batchId)
}

/** Сбой товара: операция уже отменена целиком, причину пишем отдельно */
async function failed(c: MedusaContainer, itemId: string, status: "error" | null, reason: string) {
  await db(c).raw(`update product_text_batch_item set reason = ?, ${status ? "status = 'error', " : ""}updated_at = now() where id = ? and status ${status ? "in ('pending', 'error')" : "= 'applied'"}`, [reason, itemId])
    .catch((e: Error) => c.resolve(ContainerRegistrationKeys.LOGGER).warn(`Тексты товаров: причина сбоя не записана — ${e.message}`))
}
const human = (e: Error) => (/lock timeout/i.test(e.message) ? "Товар занят другой операцией — повторите" : e.message.slice(0, 300))

async function loop(c: MedusaContainer, items: Item[], kind: "publish" | "rollback", one: (t: Trx, i: Item) => Promise<Omit<Line, "id" | "title">>) {
  const lines: Line[] = [], touched: string[] = []
  for (const i of items) {
    const base = { id: i.product_id, title: i.title ?? i.product_id }
    try {
      const r = await db(c).transaction(async (t) => {
        await t.raw("set local lock_timeout = '10s'")
        const { rows } = await t.raw("select * from product_text_batch_item where id = ? for update", [i.id])
        return one(t, { ...i, ...(rows[0] as unknown as Item) })
      })
      if (r.result === "applied" || r.result === "reverted") touched.push(i.product_id)
      lines.push({ ...base, ...r })
    } catch (e) {
      const reason = human(e as Error)
      if (e instanceof Skip) {
        // Публикация: строка закрыта как пропущенная. Откат: новый текст остаётся, причина видна в строке
        if (kind === "publish") await db(c).raw("update product_text_batch_item set status = 'skipped', reason = ?, updated_at = now() where id = ? and status in ('pending', 'error')", [reason, i.id])
        else await failed(c, i.id, null, reason)
        lines.push({ ...base, result: "skipped", reason })
      } else {
        await failed(c, i.id, kind === "publish" ? "error" : null, reason)
        lines.push({ ...base, result: "error", reason })
      }
    }
  }
  await announce(c, touched)
  return asReport(lines)
}

export async function publishBatch(c: MedusaContainer, a: { batchId: string; revision: unknown; actor: Actor }) {
  const b = await getBatch(c, a.batchId)
  if (b.approved_revision === null) throw new Skip("Партия не согласована")
  if (b.revision !== b.approved_revision || b.items.some((i) => i.needs_approval)) throw new Skip("После согласования партия изменилась. Проверьте изменённые строки и согласуйте снова")
  if (a.revision !== b.revision) throw new Skip("Партия изменилась, пока вы её смотрели. Обновите страницу")
  const s = await historyState(c)
  if (!s.trigger) throw new Error("История изменений не работает — публикация остановлена")
  if (s.without) throw new Error("Исходный снимок сделан не для всех товаров — публикация остановлена")
  const facts = await loadFacts(c, b.items.map((i) => i.product_id))
  const report = await loop(c, b.items, "publish", async (t, i) => {
    if (i.status === "skipped") return { result: "skipped", reason: i.reason }
    if (i.status === "applied" || i.status === "reverted") return { result: "untouched", reason: i.status === "applied" ? "Уже опубликовано" : "Возвращено прежнее" }
    if (i.approved_next !== i.next) throw new Skip("Строка изменилась после согласования")
    const version = await writeTexts(t, {
      productId: i.product_id, target: { description: i.next }, keys: ["description"], expect: { description: i.expected }, conflict: "После подготовки партии изменили",
      source: "batch", actor: a.actor, batchId: a.batchId,
    })
    if (!version) throw new Skip("Этот текст уже стоит на сайте")
    await reviewApplied(t, i.product_id, i.next, facts.get(i.product_id), a.actor)
    await t.raw("update product_text_batch_item set status = 'applied', reason = null, version_id = ?, revert_version_id = null, updated_at = now() where id = ?", [version, i.id])
    return { result: "applied", reason: null }
  })
  return { report, batch: await getBatch(c, a.batchId) }
}

/** Откат партии или выбранных товаров: возвращаются только поля, которые меняла партия, ровно с прежними значениями */
export async function rollbackBatch(c: MedusaContainer, a: { batchId: string; itemIds?: unknown; actor: Actor }) {
  const b = await getBatch(c, a.batchId)
  let items: Item[] = b.items
  if (a.itemIds !== undefined) {
    const set = new Set(Array.isArray(a.itemIds) ? a.itemIds : [])
    items = items.filter((i) => set.has(i.id))
    if (!items.length) throw new Skip("Не выбраны товары")
  }
  const report = await loop(c, items, "rollback", async (t, i) => {
    if (i.status !== "applied") return { result: "untouched", reason: i.status === "reverted" ? "Уже возвращено" : "Не публиковалось" }
    const v = await getVersion(t, i.version_id!)
    if (!v?.before) throw new Error("Исходная версия не найдена")
    const version = await writeTexts(t, {
      productId: i.product_id, target: v.before, keys: v.fields, expect: v.after, conflict: "После публикации изменили",
      source: "rollback", actor: a.actor, batchId: a.batchId, restoredFrom: v.id,
    })
    await t.raw("update product_text_batch_item set status = 'reverted', reason = null, revert_version_id = ?, updated_at = now() where id = ?", [version, i.id])
    return { result: "reverted", reason: null }
  })
  return { report, batch: await getBatch(c, a.batchId) }
}
