import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { MOYSKLAD_MODULE } from "../../modules/moysklad"
import MoyskladModuleService from "../../modules/moysklad/service"
import { sortSizes } from "../catalog/sizes"
import { moyskladTime } from "../moysklad/context"
import { idFromHref } from "../moysklad/types"

/**
 * Отчёты по товару (ТЗ, п. 9.4): мёртвый остаток, продаваемость (sell-through), ABC по брендам и категориям,
 * размерная сетка. Источник — МойСклад, только чтение: «Остатки» (report/stock/all) и «Прибыльность по модификациям»
 * (report/profit/byvariant) — магазин и сайт вместе. К карточкам сайта привязываем по moysklad_id размера.
 */

/** Строка «Остатков» МС по модификации (деньги — в копейках) */
export type MsStock = { meta?: { href?: string }; name?: string; code?: string; article?: string; stock?: number; price?: number; salePrice?: number; stockDays?: number; folder?: { name?: string; pathName?: string } }
/** Строка «Прибыльности» МС (деньги — в копейках) */
export type MsProfit = { assortment?: { meta?: { href?: string }; name?: string; code?: string }; sellQuantity?: number; sellSum?: number; sellCostSum?: number; returnQuantity?: number; returnSum?: number; returnCostSum?: number }
/** Размер на сайте: товар, бренд, категория */
export type SiteVariant = { product_id: string; title: string; handle: string | null; thumbnail: string | null; brand: string | null; category: string | null; size: string }

type Line = {
  key: string; ms_id: string; product: string; title: string; handle: string | null; thumbnail: string | null
  brand: string; category: string; size: string; on_site: boolean
  stock: number; cost: number; price: number; days: number | null
  sold: number; revenue: number; profit: number; returned: number
}

const rub = (kop?: number) => Math.round((kop ?? 0) / 100)
/** «Футболка Stone Island (M)» → «M» — у модификаций МС размер в скобках */
const sizeFromName = (name?: string) => name?.match(/\(([^()]+)\)\s*$/)?.[1]?.trim() || "—"
const baseName = (name?: string) => (name ?? "").replace(/\s*\([^()]+\)\s*$/, "").trim() || "Без названия"
const folderName = (f?: MsStock["folder"]) => f?.pathName?.split("/").pop() || f?.name || "Без категории"

export function joinLines(stock: MsStock[], profit: MsProfit[], site: Map<string, SiteVariant>): Line[] {
  const lines = new Map<string, Line>()
  const line = (msId: string, name: string | undefined, folder?: MsStock["folder"]) => {
    let l = lines.get(msId)
    if (!l) {
      const s = site.get(msId)
      l = {
        key: msId, ms_id: msId, product: s?.product_id ?? `ms:${baseName(name)}`, title: s?.title ?? baseName(name),
        handle: s?.handle ?? null, thumbnail: s?.thumbnail ?? null,
        brand: s?.brand ?? "Без бренда", category: s?.category ?? folderName(folder), size: s?.size ?? sizeFromName(name), on_site: !!s,
        stock: 0, cost: 0, price: 0, days: null, sold: 0, revenue: 0, profit: 0, returned: 0,
      }
      lines.set(msId, l)
    }
    return l
  }
  for (const r of stock) {
    const id = idFromHref(r.meta?.href ?? "")
    if (!id) continue
    const l = line(id, r.name, r.folder)
    l.stock = Math.max(0, r.stock ?? 0)
    l.cost = rub(r.price)
    l.price = rub(r.salePrice)
    l.days = typeof r.stockDays === "number" ? Math.round(r.stockDays) : null
  }
  for (const r of profit) {
    const id = idFromHref(r.assortment?.meta?.href ?? "")
    if (!id) continue
    const l = line(id, r.assortment?.name)
    l.sold += (r.sellQuantity ?? 0) - (r.returnQuantity ?? 0)
    l.returned += r.returnQuantity ?? 0
    l.revenue += rub(r.sellSum) - rub(r.returnSum)
    l.profit += rub(r.sellSum) - rub(r.sellCostSum) - (rub(r.returnSum) - rub(r.returnCostSum))
  }
  return [...lines.values()]
}

/** Продаваемость: доля проданного от того, что было (продано + осталось), % */
export const sellThrough = (sold: number, stock: number) => (sold + stock > 0 ? Math.round((Math.max(0, sold) / (Math.max(0, sold) + stock)) * 100) : 0)

type Prod = { id: string; title: string; handle: string | null; thumbnail: string | null; brand: string; category: string; on_site: boolean; stock: number; stock_cost: number; stock_retail: number; days: number | null; sold: number; revenue: number; profit: number; returned: number; sell_through: number; sizes: { size: string; stock: number; sold: number }[] }

export function byProduct(lines: Line[]): Prod[] {
  const m = new Map<string, Prod>()
  for (const l of lines) {
    let p = m.get(l.product)
    if (!p) {
      p = { id: l.product, title: l.title, handle: l.handle, thumbnail: l.thumbnail, brand: l.brand, category: l.category, on_site: l.on_site, stock: 0, stock_cost: 0, stock_retail: 0, days: null, sold: 0, revenue: 0, profit: 0, returned: 0, sell_through: 0, sizes: [] }
      m.set(l.product, p)
    }
    p.stock += l.stock
    p.stock_cost += l.stock * l.cost
    p.stock_retail += l.stock * l.price
    if (l.stock > 0 && l.days !== null) p.days = Math.max(p.days ?? 0, l.days)
    p.sold += l.sold; p.revenue += l.revenue; p.profit += l.profit; p.returned += l.returned
    p.sizes.push({ size: l.size, stock: l.stock, sold: l.sold })
  }
  for (const p of m.values()) {
    p.sell_through = sellThrough(p.sold, p.stock)
    const order = sortSizes(p.sizes.map((s) => s.size))
    p.sizes.sort((a, b) => order.indexOf(a.size) - order.indexOf(b.size))
  }
  return [...m.values()]
}

/** Мёртвый остаток: есть на складе, за период не продано ни штуки и лежит не меньше периода. Сверху — где заморожено больше денег */
export function deadStock(products: Prod[], days: number) {
  return products
    .filter((p) => p.stock > 0 && p.sold <= 0 && (p.days === null || p.days >= days))
    .sort((a, b) => b.stock_cost - a.stock_cost || b.stock - a.stock)
}

export type Group = { name: string; revenue: number; profit: number; sold: number; stock: number; stock_cost: number; products: number; share: number; sell_through: number; abc: "A" | "B" | "C" }

/** ABC: сортируем по выручке; A — первые 80% выручки, B — следующие 15%, C — остальное */
export function abc(products: Prod[], key: "brand" | "category"): Group[] {
  const m = new Map<string, Group>()
  for (const p of products) {
    const name = p[key]
    const g = m.get(name) ?? { name, revenue: 0, profit: 0, sold: 0, stock: 0, stock_cost: 0, products: 0, share: 0, sell_through: 0, abc: "C" as const }
    g.revenue += p.revenue; g.profit += p.profit; g.sold += p.sold; g.stock += p.stock; g.stock_cost += p.stock_cost; g.products++
    m.set(name, g)
  }
  const list = [...m.values()].sort((a, b) => b.revenue - a.revenue)
  const total = list.reduce((s, g) => s + Math.max(0, g.revenue), 0)
  let acc = 0
  for (const g of list) {
    const before = acc
    acc += Math.max(0, g.revenue)
    g.share = total ? Math.round((Math.max(0, g.revenue) / total) * 1000) / 10 : 0
    g.abc = total && before < total * 0.8 ? "A" : total && before < total * 0.95 ? "B" : "C"
    g.sell_through = sellThrough(g.sold, g.stock)
  }
  return list
}

/** Размерная сетка по категориям: сколько продали и сколько лежит в каждом размере; доля в продажах против доли на складе */
export function sizeGrid(lines: Line[]) {
  const cats = new Map<string, Map<string, { sold: number; stock: number }>>()
  for (const l of lines) {
    if (l.size === "—") continue
    const c = cats.get(l.category) ?? new Map()
    const s = c.get(l.size) ?? { sold: 0, stock: 0 }
    s.sold += Math.max(0, l.sold); s.stock += l.stock
    c.set(l.size, s)
    cats.set(l.category, c)
  }
  return [...cats.entries()].map(([category, sizes]) => {
    const sold = [...sizes.values()].reduce((a, s) => a + s.sold, 0)
    const stock = [...sizes.values()].reduce((a, s) => a + s.stock, 0)
    const order = sortSizes([...sizes.keys()])
    return {
      category, sold, stock,
      sizes: order.map((size) => {
        const s = sizes.get(size)!
        const soldShare = sold ? Math.round((s.sold / sold) * 100) : 0
        const stockShare = stock ? Math.round((s.stock / stock) * 100) : 0
        return { size, sold: s.sold, stock: s.stock, sold_share: soldShare, stock_share: stockShare, sell_through: sellThrough(s.sold, s.stock) }
      }),
    }
  }).filter((c) => c.sold + c.stock > 0).sort((a, b) => b.sold - a.sold)
}

// ——— Загрузка ———

/** Размеры сайта по id модификации МС; держим 10 минут — нужно и отчётам, и карточке клиента */
let siteCache: { at: number; map: Map<string, SiteVariant> } | null = null
export async function siteVariantsCached(c: MedusaContainer): Promise<Map<string, SiteVariant>> {
  if (siteCache && Date.now() - siteCache.at < 600_000) return siteCache.map
  const map = await siteVariants(c)
  siteCache = { at: Date.now(), map }
  return map
}

async function siteVariants(c: MedusaContainer): Promise<Map<string, SiteVariant>> {
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  const out = new Map<string, SiteVariant>()
  type P = { id: string; title: string; handle: string; thumbnail: string | null; brand?: { name?: string } | null; categories?: { name: string }[] | null; variants?: { title: string | null; metadata?: Record<string, unknown> | null }[] | null }
  const take = 1000
  for (let skip = 0; ; skip += take) {
    const { data } = await query.graph({ entity: "product", fields: ["id", "title", "handle", "thumbnail", "brand.name", "categories.name", "variants.title", "variants.metadata"], pagination: { take, skip } })
    for (const p of data as P[]) {
      for (const v of p.variants ?? []) {
        const msId = v.metadata?.moysklad_id
        if (typeof msId !== "string") continue
        out.set(msId, { product_id: p.id, title: p.title, handle: p.handle, thumbnail: p.thumbnail, brand: p.brand?.name ?? null, category: p.categories?.[0]?.name ?? null, size: v.title || "—" })
      }
    }
    if (data.length < take) return out
  }
}

export type ProductReport = Awaited<ReturnType<typeof buildReport>>

async function buildReport(c: MedusaContainer, days: number) {
  const ms: MoyskladModuleService = c.resolve(MOYSKLAD_MODULE)
  if (!ms.api.isConfigured()) throw new Error("МойСклад не подключён — отчёты строятся по его данным")
  const now = new Date()
  const [stock, profit, site] = await Promise.all([
    ms.api.listAll<MsStock>("report/stock/all", { groupBy: "variant", filter: "stockMode=positiveOnly" }),
    ms.api.listAll<MsProfit>("report/profit/byvariant", { momentFrom: moyskladTime(new Date(now.getTime() - days * 86400_000)), momentTo: moyskladTime(now) }),
    siteVariants(c),
  ])
  const lines = joinLines(stock, profit, site)
  const products = byProduct(lines)
  const dead = deadStock(products, days)
  const selling = products.filter((p) => p.sold > 0 || p.stock > 0)
  const totals = {
    revenue: products.reduce((s, p) => s + p.revenue, 0), profit: products.reduce((s, p) => s + p.profit, 0),
    sold: products.reduce((s, p) => s + p.sold, 0), stock: products.reduce((s, p) => s + p.stock, 0),
    stock_cost: products.reduce((s, p) => s + p.stock_cost, 0),
    dead_cost: dead.reduce((s, p) => s + p.stock_cost, 0), dead_count: dead.length,
  }
  return {
    days, built_at: now.toISOString(), totals,
    dead: dead.slice(0, 300),
    products: selling.sort((a, b) => b.revenue - a.revenue).slice(0, 1000),
    brands: abc(products, "brand"), categories: abc(products, "category"),
    sizes: sizeGrid(lines),
  }
}

/** Отчёт тяжёлый (тысячи строк МС) — держим 6 часов, кнопка «Обновить» пересчитывает */
const cache = new Map<number, { at: number; data: ProductReport }>()
const running = new Map<number, Promise<ProductReport>>()

export async function productReport(c: MedusaContainer, days: number, refresh = false): Promise<ProductReport> {
  const hit = cache.get(days)
  if (hit && !refresh && Date.now() - hit.at < 6 * 3_600_000) return hit.data
  const run = running.get(days) ?? buildReport(c, days).finally(() => running.delete(days))
  running.set(days, run)
  const data = await run
  cache.set(days, { at: Date.now(), data })
  return data
}
