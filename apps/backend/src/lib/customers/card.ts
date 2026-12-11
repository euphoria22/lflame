import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { LOYALTY_MODULE } from "../../modules/loyalty"
import LoyaltyModuleService from "../../modules/loyalty/service"
import { MOYSKLAD_MODULE } from "../../modules/moysklad"
import MoyskladModuleService from "../../modules/moysklad/service"
import { sortSizes } from "../catalog/sizes"
import { getLoyaltySettings } from "../loyalty/engine"
import { normalizePhone } from "../loyalty/rules"
import { idFromHref } from "../moysklad/types"
import { siteVariantsCached } from "../reports/products"

/**
 * Карточка клиента «всё в одном» (ТЗ, п. 9.5): покупки на сайте и в магазине, сумма, уровень, возвраты,
 * любимые бренды и размеры, заметки и теги сотрудников. Покупки в магазине — из журнала лояльности (по телефону),
 * состав чеков — из МойСклад (только чтение, кешируется).
 */

export type Note = { id: string; text: string; by: string; at: string }
export type Item = { title: string; brand: string | null; size: string | null; qty: number; price: number; product_id: string | null; thumbnail: string | null }
export type Purchase = { id: string; source: "site" | "shop"; name: string; date: string; amount: number; status: string; return: boolean; items: Item[] | null; order_id: string | null }

const TAG_RE = /^[\p{L}\p{N} _-]{1,30}$/u

export const cleanTags = (raw: unknown): string[] =>
  [...new Set((Array.isArray(raw) ? raw : []).map((t) => String(t).trim().toLowerCase()).filter((t) => TAG_RE.test(t)))].slice(0, 20)

/** Любимое: чаще всего покупаемые бренды и размеры (по штукам, возвраты не считаем) */
export function favourites(items: Item[]) {
  const count = (key: "brand" | "size") => {
    const m = new Map<string, number>()
    for (const i of items) { const k = i[key]; if (k && k !== "—") m.set(k, (m.get(k) ?? 0) + Math.max(0, i.qty)) }
    return [...m.entries()].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])
  }
  const sizes = count("size")
  const order = sortSizes(sizes.map(([s]) => s))
  return {
    brands: count("brand").slice(0, 5).map(([name, qty]) => ({ name, qty })),
    // Размеры: самые частые, внутри — по порядку сетки
    sizes: sizes.slice(0, 5).sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0])).map(([name, qty]) => ({ name, qty })),
  }
}

const positions = new Map<string, Item[]>()

type MsPos = { quantity: number; price: number; assortment?: { meta?: { href?: string }; name?: string } }

/** Состав чека МС: один раз на документ (документ прошлого не меняется) */
async function docItems(c: MedusaContainer, docType: string, docId: string): Promise<Item[] | null> {
  const key = `${docType}:${docId}`
  if (positions.has(key)) return positions.get(key)!
  const ms: MoyskladModuleService = c.resolve(MOYSKLAD_MODULE)
  if (!ms.api.isConfigured()) return null
  const site = await siteVariantsCached(c)
  const res = await ms.api.get<{ rows: MsPos[] }>(`entity/${docType}/${docId}/positions`, { expand: "assortment", limit: 100 }).catch(() => null)
  if (!res) return null
  const items = res.rows.map((p) => {
    const s = site.get(idFromHref(p.assortment?.meta?.href ?? "") ?? "")
    return {
      title: s?.title ?? (p.assortment?.name ?? "Товар").replace(/\s*\([^()]+\)\s*$/, ""), brand: s?.brand ?? null,
      size: s?.size ?? p.assortment?.name?.match(/\(([^()]+)\)\s*$/)?.[1] ?? null,
      qty: p.quantity, price: Math.round(p.price / 100), product_id: s?.product_id ?? null, thumbnail: s?.thumbnail ?? null,
    }
  })
  if (positions.size > 5000) positions.clear()
  positions.set(key, items)
  return items
}

type Order = {
  id: string; display_id: number; created_at: string; status: string; total: number; payment_status?: string; fulfillment_status?: string
  shipping_address?: { phone?: string | null; city?: string | null } | null
  items?: { title: string; product_title?: string | null; variant_title?: string | null; product_id?: string | null; quantity: number; unit_price: number; thumbnail?: string | null }[] | null
}

const STATUS: Record<string, string> = { pending: "новый", completed: "завершён", canceled: "отменён", archived: "в архиве", requires_action: "нужно действие", draft: "черновик" }

export async function customerCard(c: MedusaContainer, customerId: string) {
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  const customer = (await c.resolve(Modules.CUSTOMER).retrieveCustomer(customerId, { relations: ["groups", "addresses"] })) as unknown as {
    id: string; email: string; phone?: string | null; first_name?: string | null; last_name?: string | null; created_at: string; has_account: boolean
    metadata?: Record<string, unknown> | null; groups?: { id: string; name: string }[]; addresses?: { phone?: string | null; city?: string | null }[]
  }
  const { data: orders } = await query.graph({
    entity: "order",
    fields: ["id", "display_id", "created_at", "status", "total", "payment_status", "fulfillment_status", "shipping_address.phone", "shipping_address.city",
      "items.title", "items.product_title", "items.variant_title", "items.product_id", "items.quantity", "items.unit_price", "items.thumbnail"],
    filters: { customer_id: customerId },
    pagination: { take: 500, order: { created_at: "DESC" } },
  }) as unknown as { data: Order[] }

  // Бренды товаров из заказов сайта
  const pids = [...new Set(orders.flatMap((o) => (o.items ?? []).map((i) => i.product_id).filter(Boolean) as string[]))]
  const brandOf = new Map<string, string | null>()
  if (pids.length) {
    const { data } = await query.graph({ entity: "product", fields: ["id", "brand.name"], filters: { id: pids } })
    for (const p of data as { id: string; brand?: { name?: string } | null }[]) brandOf.set(p.id, p.brand?.name ?? null)
  }

  const site: Purchase[] = orders.map((o) => ({
    id: o.id, source: "site", name: `Заказ #${o.display_id}`, date: o.created_at, amount: Math.round(Number(o.total) || 0),
    status: STATUS[o.status] ?? o.status, return: false, order_id: o.id,
    items: (o.items ?? []).map((i) => ({ title: i.product_title || i.title, brand: i.product_id ? brandOf.get(i.product_id) ?? null : null, size: i.variant_title ?? null, qty: i.quantity, price: Math.round(Number(i.unit_price) || 0), product_id: i.product_id ?? null, thumbnail: i.thumbnail ?? null })),
  }))

  // Телефоны клиента: профиль, адреса, заказы — покупки в магазине ищем по ним
  const phones = [...new Set([customer.phone, ...(customer.addresses ?? []).map((a) => a.phone), ...orders.map((o) => o.shipping_address?.phone)].map(normalizePhone).filter(Boolean) as string[])]
  const loyalty = c.resolve<LoyaltyModuleService>(LOYALTY_MODULE)
  type E = { id: string; phone: string; source: string; doc_type: string; doc_id: string; doc_name: string | null; amount: number; purchased_at: string; status: string }
  type M = { phone: string; total: number; level: string; level_override: string | null }
  const [entries, members, settings] = await Promise.all([
    phones.length ? (loyalty.listLoyaltyEntries({ phone: phones }, { take: 1000, order: { purchased_at: "DESC" } }) as unknown as Promise<E[]>) : Promise.resolve([] as E[]),
    phones.length ? (loyalty.listLoyaltyMembers({ phone: phones }) as unknown as Promise<M[]>) : Promise.resolve([] as M[]),
    getLoyaltySettings(),
  ])
  const shopEntries = entries.filter((e) => e.source === "offline" && e.status !== "cancelled")
  const shop: Purchase[] = []
  for (const [i, e] of shopEntries.entries()) {
    const m = e.doc_id.match(/^ms:([a-z]+):([0-9a-f-]{36})$/)
    shop.push({
      id: e.id, source: "shop", name: e.doc_name ?? "Покупка в магазине", date: e.purchased_at, amount: e.amount, status: e.amount < 0 ? "возврат" : "в магазине",
      return: e.amount < 0, order_id: null,
      // Состав подгружаем для последних 15 покупок (остальные — по запросу не нужны для «любимого»)
      items: m && i < 15 ? await docItems(c, m[1], m[2]) : null,
    })
  }

  const all = [...site, ...shop].sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
  const bought = all.filter((p) => !p.return && p.status !== "отменён")
  const siteSum = site.filter((p) => p.status !== "отменён").reduce((s, p) => s + p.amount, 0)
  const shopSum = shop.filter((p) => !p.return).reduce((s, p) => s + p.amount, 0)
  const returns = shop.filter((p) => p.return)
  const member = members.sort((a, b) => b.total - a.total)[0] ?? null
  const tier = member ? settings.tiers.find((t) => t.code === (member.level_override ?? member.level)) : null
  const meta = customer.metadata ?? {}

  return {
    customer: {
      id: customer.id, email: customer.email, phone: customer.phone ?? null, name: [customer.first_name, customer.last_name].filter(Boolean).join(" "),
      created_at: customer.created_at, has_account: customer.has_account, groups: customer.groups ?? [],
      city: orders.find((o) => o.shipping_address?.city)?.shipping_address?.city ?? customer.addresses?.find((a) => a.city)?.city ?? null,
    },
    phones,
    totals: {
      sum: siteSum + shopSum, site_sum: siteSum, shop_sum: shopSum, count: bought.length, site_count: site.filter((p) => p.status !== "отменён").length, shop_count: shop.filter((p) => !p.return).length,
      avg: bought.length ? Math.round((siteSum + shopSum) / bought.length) : 0,
      returns_count: returns.length + site.filter((p) => p.status === "отменён").length, returns_sum: -returns.reduce((s, p) => s + p.amount, 0),
      first: bought.at(-1)?.date ?? null, last: bought[0]?.date ?? null,
    },
    loyalty: member ? { phone: member.phone, level: tier?.name ?? member.level, discount: tier?.discount ?? 0, total: member.total, manual: !!member.level_override } : null,
    favourite: favourites(bought.flatMap((p) => p.items ?? [])),
    purchases: all.slice(0, 100),
    tags: cleanTags(meta.tags),
    notes: (Array.isArray(meta.card_notes) ? meta.card_notes : []) as Note[],
  }
}

/** Заметки и теги храним в metadata клиента: card_notes, tags */
export async function updateCard(c: MedusaContainer, customerId: string, patch: { tags?: unknown; note?: unknown; remove_note?: unknown }, by: string) {
  const svc = c.resolve(Modules.CUSTOMER)
  const cur = (await svc.retrieveCustomer(customerId)) as unknown as { metadata?: Record<string, unknown> | null }
  const meta = { ...(cur.metadata ?? {}) }
  if (patch.tags !== undefined) meta.tags = cleanTags(patch.tags)
  let notes = (Array.isArray(meta.card_notes) ? meta.card_notes : []) as Note[]
  if (typeof patch.note === "string" && patch.note.trim()) {
    notes = [{ id: `n${Date.now().toString(36)}`, text: patch.note.trim().slice(0, 1000), by, at: new Date().toISOString() }, ...notes].slice(0, 100)
  }
  if (typeof patch.remove_note === "string") notes = notes.filter((n) => n.id !== patch.remove_note)
  meta.card_notes = notes
  await svc.updateCustomers(customerId, { metadata: meta })
  return { tags: cleanTags(meta.tags), notes }
}

/** Все теги клиентов — для подсказок и сегментов */
export async function allTags(c: MedusaContainer): Promise<{ tag: string; count: number }[]> {
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  const m = new Map<string, number>()
  const take = 2000
  for (let skip = 0; ; skip += take) {
    const { data } = await query.graph({ entity: "customer", fields: ["id", "metadata"], pagination: { take, skip } })
    for (const cu of data as { metadata?: Record<string, unknown> | null }[]) for (const t of cleanTags(cu.metadata?.tags)) m.set(t, (m.get(t) ?? 0) + 1)
    if (data.length < take) break
  }
  return [...m.entries()].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count)
}
