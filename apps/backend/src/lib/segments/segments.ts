import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { LOYALTY_MODULE } from "../../modules/loyalty"
import LoyaltyModuleService from "../../modules/loyalty/service"
import { MOYSKLAD_MODULE } from "../../modules/moysklad"
import MoyskladModuleService from "../../modules/moysklad/service"
import { SEGMENTS_MODULE } from "../../modules/segments"
import SegmentsModuleService from "../../modules/segments/service"
import { cleanTags } from "../customers/card"
import { getLoyaltySettings } from "../loyalty/engine"
import { normalizePhone } from "../loyalty/rules"
import { moyskladTime } from "../moysklad/context"
import { idFromHref } from "../moysklad/types"
import { listSubscribers } from "../newsletter/newsletter"
import { siteVariantsCached, SiteVariant } from "../reports/products"

/**
 * Сегменты клиентов для рассылок и акций (ТЗ, п. 9.6): «покупал бренд X», «не покупал 90 дней», «размер M»…
 * Клиент — человек по телефону (или email): аккаунт сайта и покупатель магазина из программы лояльности склеиваются.
 * Покупки в магазине — журнал лояльности; что именно купили — индекс чеков МойСклад (только чтение, обновляется ночью).
 */

export type Bought = { date: number; amount: number; brand: string | null; category: string | null; size: string | null; source: "site" | "shop" }

export type Person = {
  key: string; name: string; email: string | null; phone: string | null; customer_id: string | null
  city: string | null; tags: string[]; level: string | null; subscribed: boolean
  sum: number; count: number; site: number; shop: number; first: number | null; last: number | null
  items: Bought[]
}

export type Filters = {
  brands?: string[]; categories?: string[]; sizes?: string[]
  /** Покупки с брендом / категорией / размером — за последние N дней (0 — за всё время) */
  bought_days?: number
  min_sum?: number; max_sum?: number; min_count?: number
  /** Не покупал N дней (но покупал раньше) */
  inactive_days?: number
  /** Покупал за последние N дней */
  active_days?: number
  levels?: string[]; tags?: string[]; city?: string
  subscribed?: "yes" | "no" | ""
  source?: "site" | "shop" | "both" | ""
  contact?: "email" | "phone" | ""
}

const DAY = 86400_000
const low = (s: string) => s.trim().toLowerCase()

export function matches(p: Person, f: Filters, now = Date.now()): boolean {
  if (f.min_sum && p.sum < f.min_sum) return false
  if (f.max_sum && p.sum > f.max_sum) return false
  if (f.min_count && p.count < f.min_count) return false
  if (f.inactive_days && (!p.last || now - p.last < f.inactive_days * DAY)) return false
  if (f.active_days && (!p.last || now - p.last > f.active_days * DAY)) return false
  if (f.levels?.length && (!p.level || !f.levels.includes(p.level))) return false
  if (f.tags?.length && !f.tags.some((t) => p.tags.includes(low(t)))) return false
  if (f.city && !(p.city ?? "").toLowerCase().includes(low(f.city))) return false
  if (f.subscribed === "yes" && !p.subscribed) return false
  if (f.subscribed === "no" && p.subscribed) return false
  if (f.source === "site" && (p.site === 0 || p.shop > 0)) return false
  if (f.source === "shop" && (p.shop === 0 || p.site > 0)) return false
  if (f.source === "both" && (p.site === 0 || p.shop === 0)) return false
  if (f.contact === "email" && !p.email) return false
  if (f.contact === "phone" && !p.phone) return false
  if (f.brands?.length || f.categories?.length || f.sizes?.length) {
    const since = f.bought_days ? now - f.bought_days * DAY : 0
    const brands = new Set((f.brands ?? []).map(low)), cats = new Set((f.categories ?? []).map(low)), sizes = new Set((f.sizes ?? []).map(low))
    // Все условия по товару — в одной и той же вещи: «Stone Island размера M», а не «что-то Stone Island и что-то M»
    const hit = p.items.some((i) => i.date >= since
      && (!brands.size || (i.brand && brands.has(low(i.brand))))
      && (!cats.size || (i.category && cats.has(low(i.category))))
      && (!sizes.size || (i.size && sizes.has(low(i.size)))))
    if (!hit) return false
  }
  return true
}

// ——— Индекс чеков магазина ———

type ShopIndex = { built_at: string | null; docs: Record<string, [string, number][]> }

const segSvc = (c: MedusaContainer) => c.resolve<SegmentsModuleService>(SEGMENTS_MODULE)

/** Состав розничных продаж и отгрузок МС (id модификации, кол-во) — за 2 года, дальше — только изменённые */
export async function refreshShopIndex(c: MedusaContainer): Promise<{ docs: number; added: number }> {
  const ms: MoyskladModuleService = c.resolve(MOYSKLAD_MODULE)
  const idx = (await segSvc(c).getDoc<ShopIndex>("shop-index")) ?? { built_at: null, docs: {} }
  if (!ms.api.isConfigured()) return { docs: Object.keys(idx.docs).length, added: 0 }
  const started = new Date()
  const since = idx.built_at ? new Date(Date.parse(idx.built_at) - DAY) : new Date(Date.now() - 730 * DAY)
  let added = 0
  type Doc = { id: string; positions?: { rows?: { quantity: number; assortment?: { meta?: { href?: string } } }[] } }
  for (const entity of ["retaildemand", "demand"]) {
    // С expand МС отдаёт не больше 100 документов за запрос
    for (let offset = 0; ; offset += 100) {
      const page = await ms.api.get<{ rows: Doc[]; meta: { size: number } }>(`entity/${entity}`, { filter: `updated>=${moyskladTime(since)}`, expand: "positions", limit: 100, offset })
      for (const d of page.rows) {
        idx.docs[`${entity}:${d.id}`] = (d.positions?.rows ?? []).map((r) => [idFromHref(r.assortment?.meta?.href ?? "") ?? "", r.quantity] as [string, number]).filter(([id]) => id)
        added++
      }
      if (offset + 100 >= page.meta.size || !page.rows.length) break
    }
  }
  idx.built_at = started.toISOString()
  await segSvc(c).putDoc("shop-index", idx)
  people = null
  return { docs: Object.keys(idx.docs).length, added }
}

// ——— Люди ———

type Cust = { id: string; email: string; phone?: string | null; first_name?: string | null; last_name?: string | null; metadata?: Record<string, unknown> | null; addresses?: { city?: string | null; phone?: string | null }[] | null }
type Ord = { customer_id?: string | null; email?: string | null; created_at: string; status: string; total: number; shipping_address?: { phone?: string | null; city?: string | null } | null; items?: { product_id?: string | null; variant_title?: string | null; quantity: number }[] | null }

async function all<T>(c: MedusaContainer, entity: string, fields: string[]): Promise<T[]> {
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  const out: T[] = []
  const take = 2000
  for (let skip = 0; ; skip += take) {
    const { data } = await query.graph({ entity, fields, pagination: { take, skip } })
    out.push(...(data as T[]))
    if (data.length < take) return out
  }
}

async function buildPeople(c: MedusaContainer): Promise<Person[]> {
  const loyalty = c.resolve<LoyaltyModuleService>(LOYALTY_MODULE)
  type E = { phone: string; source: string; doc_id: string; amount: number; purchased_at: string; status: string }
  type M = { phone: string; name: string | null; email: string | null; level: string; level_override: string | null }
  const [customers, orders, entries, members, subs, site, idx] = await Promise.all([
    all<Cust>(c, "customer", ["id", "email", "phone", "first_name", "last_name", "metadata", "addresses.city", "addresses.phone"]),
    all<Ord>(c, "order", ["customer_id", "email", "created_at", "status", "total", "shipping_address.phone", "shipping_address.city", "items.product_id", "items.variant_title", "items.quantity"]),
    loyalty.listLoyaltyEntries({ source: "offline" }, { take: 500000 }) as unknown as Promise<E[]>,
    loyalty.listLoyaltyMembers({}, { take: 200000 }) as unknown as Promise<M[]>,
    listSubscribers(c),
    siteVariantsCached(c),
    segSvc(c).getDoc<ShopIndex>("shop-index"),
  ])
  const productInfo = new Map<string, SiteVariant>()
  for (const v of site.values()) if (!productInfo.has(v.product_id)) productInfo.set(v.product_id, v)
  const subscribed = new Set(subs.filter((s) => !s.unsubscribed_at).map((s) => s.email.toLowerCase()))

  const byKey = new Map<string, Person>()
  const alias = new Map<string, string>()
  const get = (phone: string | null, email: string | null): Person => {
    const keys = [phone && `p:${phone}`, email && `e:${email.toLowerCase()}`].filter(Boolean) as string[]
    const found = keys.map((k) => alias.get(k)).find(Boolean)
    let p = found ? byKey.get(found)! : undefined
    if (!p) {
      p = { key: keys[0] ?? `x:${byKey.size}`, name: "", email: null, phone: null, customer_id: null, city: null, tags: [], level: null, subscribed: false, sum: 0, count: 0, site: 0, shop: 0, first: null, last: null, items: [] }
      byKey.set(p.key, p)
    }
    for (const k of keys) alias.set(k, p.key)
    if (phone && !p.phone) p.phone = phone
    if (email && !p.email) p.email = email.toLowerCase()
    return p
  }
  const byCustomer = new Map<string, Person>()
  for (const cu of customers) {
    const phone = normalizePhone(cu.phone) ?? (cu.addresses ?? []).map((a) => normalizePhone(a.phone)).find(Boolean) ?? null
    const p = get(phone, cu.email)
    p.customer_id = cu.id
    p.name = [cu.first_name, cu.last_name].filter(Boolean).join(" ") || p.name
    p.tags = cleanTags(cu.metadata?.tags)
    p.city = cu.addresses?.find((a) => a.city)?.city ?? p.city
    byCustomer.set(cu.id, p)
  }
  for (const m of members) {
    const p = get(m.phone, m.email)
    if (!p.name && m.name) p.name = m.name
    p.level = m.level_override ?? m.level
  }
  const add = (p: Person, date: number, amount: number, source: "site" | "shop") => {
    p.sum += amount
    if (amount > 0) { p.count++; source === "site" ? p.site++ : p.shop++ }
    p.first = p.first === null ? date : Math.min(p.first, date)
    if (amount > 0) p.last = p.last === null ? date : Math.max(p.last, date)
  }
  for (const o of orders) {
    if (o.status === "canceled" || o.status === "draft") continue
    const p = (o.customer_id && byCustomer.get(o.customer_id)) || get(normalizePhone(o.shipping_address?.phone), o.email ?? null)
    const date = Date.parse(o.created_at)
    add(p, date, Math.round(Number(o.total) || 0), "site")
    if (!p.city && o.shipping_address?.city) p.city = o.shipping_address.city
    for (const i of o.items ?? []) {
      const info = i.product_id ? productInfo.get(i.product_id) : undefined
      p.items.push({ date, amount: 0, brand: info?.brand ?? null, category: info?.category ?? null, size: i.variant_title ?? null, source: "site" })
    }
  }
  for (const e of entries) {
    if (e.status === "cancelled") continue
    const p = get(e.phone, null)
    const date = Date.parse(e.purchased_at)
    add(p, date, e.amount, "shop")
    const m = e.doc_id.match(/^ms:([a-z]+):(.+)$/)
    for (const [msId, qty] of (m && idx?.docs[`${m[1]}:${m[2]}`]) || []) {
      if (qty <= 0) continue
      const v = site.get(msId)
      p.items.push({ date, amount: 0, brand: v?.brand ?? null, category: v?.category ?? null, size: v?.size ?? null, source: "shop" })
    }
  }
  for (const p of byKey.values()) p.subscribed = !!p.email && subscribed.has(p.email)
  return [...byKey.values()]
}

let people: { at: number; list: Person[] } | null = null

export async function loadPeople(c: MedusaContainer, refresh = false): Promise<Person[]> {
  if (people && !refresh && Date.now() - people.at < 10 * 60_000) return people.list
  const list = await buildPeople(c)
  people = { at: Date.now(), list }
  return list
}

/** Варианты для фильтров: бренды, категории, размеры, уровни, теги */
export async function segmentOptions(c: MedusaContainer) {
  const [list, settings, idx, saved] = await Promise.all([loadPeople(c), getLoyaltySettings(), segSvc(c).getDoc<ShopIndex>("shop-index"), savedSegments(c)])
  const count = (pick: (b: Bought) => string | null) => {
    const m = new Map<string, number>()
    for (const p of list) for (const v of new Set(p.items.map(pick).filter(Boolean) as string[])) m.set(v, (m.get(v) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, people: n }))
  }
  const tags = new Map<string, number>()
  for (const p of list) for (const t of p.tags) tags.set(t, (tags.get(t) ?? 0) + 1)
  return {
    brands: count((b) => b.brand), categories: count((b) => b.category), sizes: count((b) => b.size),
    levels: settings.tiers.map((t) => ({ code: t.code, name: t.name })),
    tags: [...tags.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, people: n })),
    people: list.length, shop_index_at: idx?.built_at ?? null, saved,
  }
}

export function cleanFilters(raw: unknown): Filters {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  const arr = (v: unknown) => (Array.isArray(v) ? v.map(String).map((s) => s.trim()).filter(Boolean).slice(0, 50) : [])
  const n = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : 0)
  const pick = <T extends string>(v: unknown, ok: T[]): T | "" => (ok.includes(v as T) ? (v as T) : "")
  return {
    brands: arr(r.brands), categories: arr(r.categories), sizes: arr(r.sizes), bought_days: n(r.bought_days),
    min_sum: n(r.min_sum), max_sum: n(r.max_sum), min_count: n(r.min_count), inactive_days: n(r.inactive_days), active_days: n(r.active_days),
    levels: arr(r.levels), tags: arr(r.tags), city: typeof r.city === "string" ? r.city.trim().slice(0, 60) : "",
    subscribed: pick<"yes" | "no">(r.subscribed, ["yes", "no"]), source: pick<"site" | "shop" | "both">(r.source, ["site", "shop", "both"]), contact: pick<"email" | "phone">(r.contact, ["email", "phone"]),
  }
}

const row = (p: Person) => ({
  key: p.key, name: p.name, email: p.email, phone: p.phone, customer_id: p.customer_id, city: p.city, tags: p.tags, level: p.level, subscribed: p.subscribed,
  sum: p.sum, count: p.count, site: p.site, shop: p.shop,
  first: p.first ? new Date(p.first).toISOString() : null, last: p.last ? new Date(p.last).toISOString() : null,
})

export async function runSegment(c: MedusaContainer, f: Filters) {
  const list = (await loadPeople(c)).filter((p) => matches(p, f)).sort((a, b) => b.sum - a.sum)
  return {
    count: list.length,
    with_email: list.filter((p) => p.email).length, with_phone: list.filter((p) => p.phone).length,
    with_account: list.filter((p) => p.customer_id).length, subscribed: list.filter((p) => p.subscribed).length,
    sum: list.reduce((s, p) => s + p.sum, 0),
    rows: list.slice(0, 200).map(row),
    all: list,
  }
}

export function segmentCsv(list: Person[]): string {
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`
  const head = "имя;email;телефон;город;уровень;сумма покупок;покупок;последняя покупка;подписан на рассылку;теги"
  return "﻿" + [head, ...list.map((p) => [p.name, p.email, p.phone, p.city, p.level, p.sum, p.count, p.last ? new Date(p.last).toLocaleDateString("ru-RU") : "", p.subscribed ? "да" : "нет", p.tags.join(", ")].map(esc).join(";"))].join("\r\n")
}

// ——— Сохранённые сегменты и группы клиентов ———

export type Saved = { id: string; name: string; filters: Filters; group_id: string | null; synced_at: string | null; count: number | null }

export async function savedSegments(c: MedusaContainer): Promise<Saved[]> {
  return (await segSvc(c).getDoc<Saved[]>("saved")) ?? []
}

export async function saveSegment(c: MedusaContainer, input: { id?: string; name?: string; filters?: unknown; remove?: boolean }): Promise<Saved[]> {
  let list = await savedSegments(c)
  if (input.remove) list = list.filter((s) => s.id !== input.id)
  else {
    const name = String(input.name ?? "").trim().slice(0, 60)
    if (!name) throw new Error("Назовите сегмент")
    const filters = cleanFilters(input.filters)
    const cur = list.find((s) => s.id === input.id)
    if (cur) Object.assign(cur, { name, filters })
    else list.push({ id: `seg${Date.now().toString(36)}`, name, filters, group_id: null, synced_at: null, count: null })
  }
  await segSvc(c).putDoc("saved", list)
  return list
}

/**
 * Группа клиентов «Сегмент: …» в Medusa — для промокодов и прайс-листов (условие «группа клиентов»).
 * В группу попадают только те, у кого есть аккаунт на сайте; состав заменяется целиком.
 */
export async function syncGroup(c: MedusaContainer, id: string): Promise<Saved> {
  const list = await savedSegments(c)
  const seg = list.find((s) => s.id === id)
  if (!seg) throw new Error("Сегмент не найден")
  const svc = c.resolve(Modules.CUSTOMER)
  const ids = (await runSegment(c, seg.filters)).all.map((p) => p.customer_id).filter(Boolean) as string[]
  let groupId = seg.group_id
  const name = `Сегмент: ${seg.name}`
  if (groupId) {
    const g = await svc.retrieveCustomerGroup(groupId).catch(() => null)
    if (!g) groupId = null
    else if (g.name !== name) await svc.updateCustomerGroups(groupId, { name })
  }
  if (!groupId) {
    const [g] = (await svc.listCustomerGroups({ name }, { take: 1 })) as { id: string }[]
    groupId = g?.id ?? (await svc.createCustomerGroups({ name, metadata: { segment_id: seg.id } })).id
  }
  const current = (await svc.listCustomerGroupCustomers({ customer_group_id: groupId }, { take: 100000 })) as unknown as { customer_id: string }[]
  const have = new Set(current.map((r) => r.customer_id))
  const want = new Set(ids)
  const remove = [...have].filter((x) => !want.has(x)).map((customer_id) => ({ customer_id, customer_group_id: groupId! }))
  const add = [...want].filter((x) => !have.has(x)).map((customer_id) => ({ customer_id, customer_group_id: groupId! }))
  if (remove.length) await svc.removeCustomerFromGroup(remove)
  if (add.length) await svc.addCustomerToGroup(add)
  Object.assign(seg, { group_id: groupId, synced_at: new Date().toISOString(), count: ids.length })
  await segSvc(c).putDoc("saved", list)
  return seg
}

/** Ночью: индекс чеков и обновление групп сохранённых сегментов */
export async function nightlySegments(c: MedusaContainer) {
  const idx = await refreshShopIndex(c)
  await loadPeople(c, true)
  let groups = 0
  for (const s of await savedSegments(c)) if (s.group_id) { await syncGroup(c, s.id); groups++ }
  return { ...idx, groups }
}
