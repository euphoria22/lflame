import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { randomUUID } from "crypto"
import { COLOR_NAMES } from "../catalog/colors"
import { changedKeys, cleanDescription, isKey, TEXT_KEYS, TextKey, textsOf } from "./fields"
import { Facts, factsOf, needsText, QueueRow, Review } from "./review"
import { Actor, announce, db, getVersion, lockProduct, Skip, Trx, Version, writeTexts } from "./write"

/** Один товар (ТЗ, п. 9.12): история, возврат версии, публикация проверенного описания, очередь «Нужно описание» */

const CHANGED = "Текст изменили, пока страница была открыта. Обновите страницу и проверьте"
const last = async (t: Trx, id: string) =>
  (await t.raw("select id from product_text_version where product_id = ? order by created_at desc, id desc limit 1", [id])).rows[0]?.id as string | undefined

export async function productHistory(c: MedusaContainer, id: string) {
  const { rows } = await db(c).raw("select id, title, handle, description, metadata from product where id = ? and deleted_at is null", [id])
  const p = rows[0] as { id: string; title: string; handle: string; description: string | null; metadata: Record<string, unknown> | null } | undefined
  if (!p) return null
  const { rows: versions } = await db(c).raw(
    `select v.*, b.name as batch_name from product_text_version v left join product_text_batch b on b.id = v.batch_id
     where v.product_id = ? order by v.created_at desc, v.id desc limit 200`, [id])
  return { product: { id: p.id, title: p.title, handle: p.handle }, current: textsOf(p), versions: versions as unknown as (Version & { batch_name: string | null })[] }
}

/** Вернуть тексты версии. head — последняя версия, которую видел сотрудник: появилась новее — ничего не меняем */
export async function restoreVersion(c: MedusaContainer, a: { productId: string; versionId: string; head: string; fields?: unknown; actor: Actor }) {
  const version = await db(c).transaction(async (t) => {
    const p = await lockProduct(t, a.productId)
    if ((await last(t, a.productId)) !== a.head) throw new Skip(CHANGED)
    const v = await getVersion(t, a.versionId)
    if (!v || v.product_id !== a.productId) throw new Skip("Версия не найдена")
    const keys = Array.isArray(a.fields) && a.fields.length ? (a.fields.filter(isKey) as TextKey[]) : [...TEXT_KEYS]
    const now = textsOf(p)
    return writeTexts(t, { productId: a.productId, target: v.after, keys: changedKeys(now, v.after, keys), expect: now, conflict: CHANGED, source: "rollback", actor: a.actor, restoredFrom: v.id })
  })
  if (version) await announce(c, [a.productId])
  return { version, changed: Boolean(version) }
}

async function saveReview(t: Trx, productId: string, description: string, facts: Facts, actor: Actor) {
  await t.raw(
    `insert into product_text_review (id, product_id, description, facts, reviewed_by, reviewed_at) values (?, ?, ?, ?::jsonb, ?, now())
     on conflict (product_id) where deleted_at is null do update set description = excluded.description, facts = excluded.facts, reviewed_by = excluded.reviewed_by, reviewed_at = now(), updated_at = now()`,
    [`ptr_${randomUUID().replace(/-/g, "")}`, productId, description, JSON.stringify(facts), actor.name])
}

/** Опубликовать проверенное описание и поставить отметку «проверено» — одной операцией. Текст не изменился — только отметка */
export async function publishDescription(c: MedusaContainer, a: { productId: string; description: unknown; head: string; actor: Actor }) {
  const description = cleanDescription(a.description)
  const facts = (await loadFacts(c, [a.productId])).get(a.productId)
  if (!facts) throw new Skip("Товар не найден")
  const version = await db(c).transaction(async (t) => {
    const p = await lockProduct(t, a.productId)
    if ((await last(t, a.productId)) !== a.head) throw new Skip(CHANGED)
    const now = textsOf(p)
    const same = (p.description ?? "").trim() === description
    const v = same ? null : await writeTexts(t, { productId: a.productId, target: { description }, keys: ["description"], expect: now, conflict: CHANGED, source: "publish", actor: a.actor })
    await saveReview(t, a.productId, description, facts, a.actor)
    return v
  })
  if (version) await announce(c, [a.productId])
  return { version, changed: Boolean(version) }
}

/** Отметка «проверено» после публикации партии: текст согласовал владелец */
export const reviewApplied = (t: Trx, productId: string, description: string, facts: Facts | undefined, actor: Actor) =>
  facts ? saveReview(t, productId, description, facts, actor) : Promise.resolve()

type Raw = {
  id: string; handle: string; title: string; description: string | null; thumbnail: string | null; created_at: string | Date; metadata: Record<string, unknown> | null
  brand?: { name?: string | null } | null; categories?: { name?: string | null }[] | null
}
const FIELDS = ["id", "handle", "title", "description", "thumbnail", "created_at", "metadata", "brand.name", "categories.name"]
const str = (v: unknown) => (typeof v === "string" ? v : "")
const row = (p: Raw): QueueRow => {
  const color = str(p.metadata?.color)
  return {
    id: p.id, handle: p.handle, title: p.title, description: p.description, thumbnail: p.thumbnail, created_at: new Date(p.created_at).toISOString(),
    brand: p.brand?.name ?? "", category: (p.categories ?? []).map((x) => x.name ?? "").sort().join(", "), color: COLOR_NAMES[color as keyof typeof COLOR_NAMES] ?? color, specs: str(p.metadata?.old_site_specs),
  }
}
async function load(c: MedusaContainer, filters: Record<string, unknown>) {
  const { data } = await c.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "product", fields: FIELDS, filters, pagination: { take: 100000, order: { created_at: "DESC" } } })
  return (data as unknown as Raw[]).map(row)
}
export const loadFacts = async (c: MedusaContainer, ids: string[]) => new Map((await load(c, { id: ids })).map((r) => [r.id, factsOf(r)]))

/** Товары на сайте, которым нужно описание. head — для публикации прямо из списка */
export async function textQueue(c: MedusaContainer) {
  const [rows, { rows: reviews }, { rows: heads }] = await Promise.all([
    load(c, { status: "published" }),
    db(c).raw("select product_id, description, facts from product_text_review where deleted_at is null"),
    db(c).raw("select distinct on (product_id) product_id, id from product_text_version order by product_id, created_at desc, id desc"),
  ])
  const head = new Map(heads.map((r) => [r.product_id as string, r.id as string]))
  return needsText(rows, new Map(reviews.map((r) => [r.product_id as string, r as unknown as Review]))).map((r) => ({ ...r, head: head.get(r.id) ?? null }))
}
