import { MedusaContainer } from "@medusajs/framework/types"
import { randomUUID } from "crypto"
import { COLOR_NAMES } from "../catalog/colors"
import { cleanDescription, isKey, LABELS, plain, TextKey, Texts, textsOf } from "./fields"
import { changedFacts, describeFacts, Facts, factsOf, needsText, QueueRow, readFacts, Review } from "./review"
import { Actor, announce, db, getVersion, locked, lockProduct, Recheck, Skip, Trx, Version, writeTexts } from "./write"

/** Один товар (ТЗ, п. 9.12): история, возврат версии, публикация проверенного описания, очередь «Нужно описание» */

const CHANGED = "Текст изменили, пока страница была открыта. Обновите страницу и проверьте"
const last = async (t: Trx, id: string) =>
  (await t.raw("select id from product_text_version where product_id = ? order by created_at desc, id desc limit 1", [id])).rows[0]?.id as string | undefined

export async function productHistory(c: MedusaContainer, id: string) {
  const { rows } = await db(c).raw("select id, title, handle, description, metadata from product where id = ? and deleted_at is null", [id])
  const p = rows[0] as { id: string; title: string; handle: string; description: string | null; metadata: Record<string, unknown> | null } | undefined
  if (!p) return null
  const [facts, { rows: versions }, { rows: drafts }] = await Promise.all([
    loadFacts(db(c), [id]),
    db(c).raw(
      `select v.*, b.name as batch_name from product_text_version v left join product_text_batch b on b.id = v.batch_id
       where v.product_id = ? order by v.created_at desc, v.id desc limit 200`, [id]),
    db(c).raw("select id, field, text, base, actor_id, actor_name, updated_at from product_text_draft where product_id = ? and deleted_at is null order by updated_at desc", [id]),
  ])
  return { product: { id: p.id, title: p.title, handle: p.handle }, current: textsOf(p), facts: facts.get(id)!, drafts, versions: versions as unknown as (Version & { batch_name: string | null })[] }
}

/**
 * Вернуть тексты версии. Без явного выбора — только описание: SEO и характеристики могли поправить позже.
 * head — последняя версия, которую видел сотрудник: появилась новее — ничего не меняем
 */
export async function restoreVersion(c: MedusaContainer, a: { productId: string; versionId: string; head: string; fields?: unknown; actor: Actor }) {
  const keys: TextKey[] = a.fields === undefined ? ["description"] : Array.isArray(a.fields) ? a.fields.filter(isKey) : []
  if (!keys.length) throw new Skip("Выберите, что вернуть")
  const version = await locked(c, [a.productId], () => db(c).transaction(async (t) => {
    const p = await lockProduct(t, a.productId)
    if ((await last(t, a.productId)) !== a.head) throw new Skip(CHANGED)
    const v = await getVersion(t, a.versionId)
    if (!v || v.product_id !== a.productId) throw new Skip("Версия не найдена")
    return writeTexts(t, { productId: a.productId, target: v.after, keys, expect: textsOf(p), conflict: CHANGED, source: "rollback", actor: a.actor, restoredFrom: v.id })
  }))
  if (version) await announce(c, [a.productId])
  return { version, changed: Boolean(version) }
}

async function saveReview(t: Trx, productId: string, description: string, facts: Facts, actor: Actor) {
  await t.raw(
    `insert into product_text_review (id, product_id, description, facts, reviewed_by, reviewed_at) values (?, ?, ?, ?::jsonb, ?, now())
     on conflict (product_id) where deleted_at is null do update set description = excluded.description, facts = excluded.facts, reviewed_by = excluded.reviewed_by, reviewed_at = now(), updated_at = now()`,
    [`ptr_${randomUUID().replace(/-/g, "")}`, productId, description, JSON.stringify(facts), actor.name])
}

/** Строка товара уже заблокирована. Человек согласовал текст по другим данным — не пишем: он мог устареть */
export async function sameFacts(t: Trx, productId: string, seen: Facts | null) {
  const now = (await loadFacts(t, [productId])).get(productId)
  if (!now) throw new Skip("Товар не найден")
  if (!seen) throw new Recheck("Не сохранены исходные данные, по которым проверяли текст. Проверьте ещё раз", { was: null, now })
  if (changedFacts(seen, now).length) throw new Recheck(`Изменились исходные данные: ${describeFacts(seen, now)}`, { was: seen, now })
}

/** Опубликовать проверенное описание и поставить отметку «проверено» — одной операцией. facts — данные товара, которые сотрудник видел на экране */
export async function publishDescription(c: MedusaContainer, a: { productId: string; description: unknown; head: string; facts: unknown; actor: Actor }) {
  const description = cleanDescription(a.description), facts = readFacts(a.facts)
  const version = await locked(c, [a.productId], () => db(c).transaction(async (t) => {
    const p = await lockProduct(t, a.productId)
    await sameFacts(t, a.productId, facts)
    if ((await last(t, a.productId)) !== a.head) throw new Skip(CHANGED)
    const same = plain(p.description) === description
    const v = same ? null : await writeTexts(t, { productId: a.productId, target: { description }, keys: ["description"], expect: textsOf(p), conflict: CHANGED, source: "publish", actor: a.actor })
    await saveReview(t, a.productId, description, facts!, a.actor)
    return v
  }))
  if (version) await announce(c, [a.productId])
  return { version, changed: Boolean(version) }
}

/** Отметка «проверено» после публикации партии — с теми данными, по которым текст согласовал владелец */
export const reviewApplied = (t: Trx, productId: string, description: string, facts: Facts, actor: Actor) => saveReview(t, productId, description, facts, actor)

/** Отложенный вариант сотрудника: поставить на сайт или убрать. seen — текст, с которым его сравнили */
export async function resolveDraft(c: MedusaContainer, a: { productId: string; draftId: string; action: unknown; seen: unknown; actor: Actor; edit: boolean }) {
  const apply = a.action === "apply"
  const version = await locked(c, [a.productId], () => db(c).transaction(async (t) => {
    const p = await lockProduct(t, a.productId)
    const { rows } = await t.raw("select * from product_text_draft where id = ? and product_id = ? and deleted_at is null for update", [a.draftId, a.productId])
    const d = rows[0]
    if (!d) throw new Skip("Этого варианта уже нет. Обновите страницу")
    if (!a.edit && (apply || d.actor_id !== a.actor.id)) throw new Skip("Нужно право «Товары → менять» в вашей роли")
    const key = d.field as TextKey, now = textsOf(p)
    if (apply && plain(now[key]) !== plain(a.seen)) throw new Skip(`${LABELS[key]}: на сайте уже другой текст. Обновите страницу и сравните снова`)
    const v = apply ? await writeTexts(t, { productId: a.productId, target: { [key]: d.text || null } as Texts, keys: [key], expect: now, conflict: CHANGED, source: "card", actor: a.actor }) : null
    await t.raw("delete from product_text_draft where id = ?", [a.draftId])
    return v
  }))
  if (version) await announce(c, [a.productId])
  return { version, changed: Boolean(version) }
}

const str = (v: unknown) => (typeof v === "string" ? v : "")
/** Данные читаем тем же запросом везде — и в списке, и внутри операции записи: сравниваются одинаковые значения */
async function load(t: Trx, where: string, bind: unknown[] = []): Promise<QueueRow[]> {
  const { rows } = await t.raw(
    `select p.id, p.handle, p.title, p.description, p.thumbnail, p.created_at, p.metadata -> 'color' as color, p.metadata -> 'old_site_specs' as specs,
       (select b.name from product_product_brand_brand l join brand b on b.id = l.brand_id and b.deleted_at is null where l.product_id = p.id and l.deleted_at is null order by b.name limit 1) as brand,
       array(select c.name from product_category_product x join product_category c on c.id = x.product_category_id and c.deleted_at is null where x.product_id = p.id) as categories
     from product p where p.deleted_at is null and ${where} order by p.created_at desc, p.id`, bind)
  return rows.map((p) => {
    const color = str(p.color)
    return {
      id: String(p.id), handle: str(p.handle), title: str(p.title), description: (p.description as string | null) ?? null, thumbnail: (p.thumbnail as string | null) ?? null,
      created_at: new Date(p.created_at as string).toISOString(), brand: str(p.brand), category: [...(p.categories as string[])].sort().join(", "),
      color: COLOR_NAMES[color as keyof typeof COLOR_NAMES] ?? color, specs: str(p.specs),
    }
  })
}
export const loadFacts = async (t: Trx, ids: string[]) => new Map((await load(t, "p.id = any(?::text[])", [ids])).map((r) => [r.id, factsOf(r)]))

/** Товары на сайте, которым нужно описание. head и facts — для публикации прямо из списка */
export async function textQueue(c: MedusaContainer) {
  const [rows, { rows: reviews }, { rows: heads }] = await Promise.all([
    load(db(c), "p.status = 'published'"),
    db(c).raw("select product_id, description, facts from product_text_review where deleted_at is null"),
    db(c).raw("select distinct on (product_id) product_id, id from product_text_version order by product_id, created_at desc, id desc"),
  ])
  const head = new Map(heads.map((r) => [r.product_id as string, r.id as string])), facts = new Map(rows.map((r) => [r.id, factsOf(r)]))
  const seen = new Map(reviews.map((r) => [r.product_id as string, r as unknown as Review]))
  return needsText(rows, seen).map((r) => ({ ...r, head: head.get(r.id) ?? null, facts: facts.get(r.id)!, checked: r.reviewed ? seen.get(r.id)!.facts : null }))
}

/**
 * Исходные поля для подготовки партии: ровно то, что хранится в базе. С витрины брать нельзя — при пустом описании она показывает
 * свою фразу, а строки характеристик без подписи дописывает к описанию
 */
export async function sourceTexts(c: MedusaContainer) {
  return (await load(db(c), "p.status = 'published'")).map((r) => ({ handle: r.handle, old: r.description, facts: factsOf(r) }))
}
