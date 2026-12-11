import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { MOYSKLAD_MODULE } from "../../modules/moysklad"
import MoyskladModuleService from "../../modules/moysklad/service"
import { BrandMatcher, matchBrand } from "../catalog/brands"
import { BRAND_MODULE } from "../../modules/brand"
import { idFromHref } from "../moysklad/types"
import { loadPreorderHistory, preorderProductsFor } from "./preorder-history"
import { emptySales, Sales, SaleType, Settings, typeOfChannel } from "./calc"

/**
 * Продажи за месяц из МоегоСклада для расчёта зарплат (ТЗ, п. 9.1). Только чтение.
 * Отгрузки и розничные чеки — по дате документа. Возврат относится к месяцу продажи (10.12.2026):
 * - возврат продажи этого месяца — в этот месяц, даже если оформлен в следующем;
 * - возврат продажи прошлого месяца — к прошлому месяцу (если тот закрыт — перерасчёт удержанием, salary.ts);
 * - возврат более старой продажи или без ссылки на продажу — в месяц оформления.
 * Месяц — по Омску (UTC+6); МС принимает и отдаёт время по Москве (UTC+3).
 * Услуги (доставка) в продажи не входят.
 */

type Meta = { href: string; type?: string }
type Position = {
  quantity: number
  price: number
  discount?: number
  assortment?: { meta: Meta; name?: string; product?: { meta: Meta } }
}
type Doc = {
  moment?: string
  salesChannel?: { meta: Meta }
  customerOrder?: { meta: Meta }
  demand?: { moment?: string; salesChannel?: { meta: Meta }; customerOrder?: { meta: Meta } }
  positions?: { rows?: Position[]; meta?: { size: number; href: string } }
}

const SOURCES: { entity: string; sign: 1 | -1; expand: string }[] = [
  { entity: "retaildemand", sign: 1, expand: "positions.assortment" },
  { entity: "demand", sign: 1, expand: "positions.assortment" },
  // Продажа возврата (demand) — для месяца продажи и канала, если у самого возврата канал не указан
  { entity: "retailsalesreturn", sign: -1, expand: "positions.assortment,demand" },
  { entity: "salesreturn", sign: -1, expand: "positions.assortment,demand" },
]

/** Границы месяца по Омску во времени МС (Москва): 1-е число 00:00 по Омску = последний день прошлого месяца 21:00 по Москве */
/** Месяц по Омску для времени МС («2026-11-30 22:00:00.000» по Москве → «2026-12») */
export function msMonth(moment: string): string {
  return new Date(Date.parse(`${moment.slice(0, 19).replace(" ", "T")}+03:00`) + 6 * 3600_000).toISOString().slice(0, 7)
}

export const addMonths = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)
}

/** К какому месяцу относится возврат (правила — в начале файла) */
export function returnMonth(returnedAt: string, soldAt: string | undefined): string {
  const r = msMonth(returnedAt)
  if (!soldAt) return r
  const sold = msMonth(soldAt)
  return sold >= addMonths(r, -1) && sold <= r ? sold : r
}

/** Календарный месяц по Москве — как в отчётах МС («Прибыли и убытки») */
export function msCalendarRange(month: string): { from: string; to: string } {
  return { from: `${month}-01 00:00:00`, to: `${addMonths(month, 1)}-01 00:00:00` }
}

export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number)
  const fmt = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ")
  // Омск UTC+6, Москва UTC+3: полночь по Омску = 21:00 по Москве накануне
  const start = new Date(Date.UTC(y, m - 1, 1) - 3 * 3600_000)
  const end = new Date(Date.UTC(y, m, 1) - 3 * 3600_000)
  return { from: fmt(start), to: fmt(end) }
}

/** Названия каналов продаж МС: id → название */
export async function loadChannels(ms: MoyskladModuleService): Promise<Map<string, string>> {
  const rows = await ms.api.listAll<{ id: string; name: string }>("entity/saleschannel")
  return new Map(rows.map((r) => [r.id, r.name]))
}

/** Бренд товара МС: по товару на сайте (external_id), иначе — по названию позиции */
async function brandLookup(container: MedusaContainer, preorderIds: Set<string>) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "product", fields: ["external_id", "title", "metadata", "brand.name"], pagination: { take: 50000 } })
  const byMs = new Map<string, string>()
  // Названия товаров сайта; предзаказы — из истории отметок (preorder-history.ts)
  const titles = new Map<string, string>()
  for (const p of data as { external_id?: string | null; title?: string; metadata?: Record<string, unknown> | null; brand?: { name?: string } | null }[]) {
    if (!p.external_id) continue
    if (p.brand?.name) byMs.set(p.external_id, p.brand.name)
    if (p.title) titles.set(p.external_id, p.title)
  }
  let matchers: BrandMatcher[] = []
  try {
    const brands = await (container.resolve(BRAND_MODULE) as { listBrands: (f: object, c: object) => Promise<{ id: string; name: string; aliases: unknown }[]> }).listBrands({}, { take: 10000 })
    matchers = brands.map((b) => ({ key: b.id, name: b.name, aliases: (b.aliases as string[] | null) ?? [] }))
  } catch {
    // без справочника брендов — только товары сайта
  }
  const cache = new Map<string, string>()
  return (a: NonNullable<Position["assortment"]>) => {
    const productId = (a.meta.type === "variant" ? idFromHref(a.product?.meta.href ?? "") : idFromHref(a.meta.href)) ?? ""
    // Название товара без размера: «Куртка X (M)» → «Куртка X»
    const name = titles.get(productId) ?? (a.name ?? "").replace(/\s*\([^()]*\)\s*$/, "")
    let brand = byMs.get(productId)
    if (!brand) {
      const raw = a.name ?? ""
      if (!cache.has(raw)) cache.set(raw, matchBrand(raw, matchers)?.brand.name ?? "Без бренда")
      brand = cache.get(raw)!
    }
    return { brand, product: productId || name, name, preorder: preorderIds.has(productId) }
  }
}

type ProfitRow = { assortment?: { meta: Meta }; sellQuantity?: number; sellCost?: number; sellCostSum?: number; returnQuantity?: number; returnCostSum?: number }

/**
 * Себестоимость единицы товара по МС (копейки): отчёт «Прибыльность по модификациям» за период.
 * МС считает её сам по приёмкам; в позициях отгрузок и чеков себестоимости товара нет (только у услуг).
 */
async function loadUnitCosts(ms: MoyskladModuleService, from: string, to: string): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  const rows = await ms.api.listAll<ProfitRow>("report/profit/byvariant", { momentFrom: from, momentTo: to })
  for (const r of rows) {
    const id = idFromHref(r.assortment?.meta.href ?? "")
    if (!id) continue
    const unit = r.sellQuantity ? (r.sellCostSum ?? 0) / r.sellQuantity
      : r.returnQuantity ? (r.returnCostSum ?? 0) / r.returnQuantity : (r.sellCost ?? 0)
    if (unit > 0) out.set(id, unit)
  }
  return out
}

export type Currency = { id: string; name: string; isoCode?: string; rate: number; multiplicity?: number; default?: boolean }

/** Валюты МС: id → валюта; rate — рублей за multiplicity единиц (у рубля 1) */
export async function loadCurrencies(ms: MoyskladModuleService): Promise<Map<string, Currency>> {
  const rows = await ms.api.listAll<Currency>("entity/currency")
  return new Map(rows.map((r) => [r.id, r]))
}

/** В рубли по курсу из справочника валют МС */
export const toRub = (value: number, cur?: Currency) => (cur && !cur.default ? (value * (cur.rate || 1)) / (cur.multiplicity || 1) : value)

type BuyPrice = { rub: number; value: number; currency: string; foreign: boolean }

/**
 * Закупочные цены товаров МС (копейки, в рублях): запасной вариант, если товара нет в отчёте о прибыльности.
 * Цена в валюте переводится в рубли по курсу из справочника валют МС (на сегодня).
 */
async function loadBuyPrices(ms: MoyskladModuleService): Promise<Map<string, BuyPrice>> {
  const currencies = await loadCurrencies(ms).catch(() => new Map<string, Currency>())
  const rows = await ms.api.listAll<{ id: string; buyPrice?: { value?: number; currency?: { meta: Meta } } }>("entity/product")
  const out = new Map<string, BuyPrice>()
  for (const r of rows) {
    const value = r.buyPrice?.value ?? 0
    if (value <= 0) continue
    const cur = currencies.get(idFromHref(r.buyPrice?.currency?.meta.href ?? "") ?? "")
    out.set(r.id, { rub: toRub(value, cur), value, currency: cur?.isoCode || cur?.name || "RUB", foreign: !!cur && !cur.default })
  }
  return out
}

/**
 * manualCosts — себестоимость за штуку (₽), которую владелец проставил в «Финансах» товарам без себестоимости в МС.
 * Порядок: отчёт МС о прибыльности → проставленная вручную → закупочная цена товара в МС.
 */
/**
 * mode «salary» — для зарплат: месяц по Омску, возврат — к месяцу продажи (правила — в начале файла).
 * mode «finance» — для «Финансов», как отчёт МС «Прибыли и убытки»: календарный месяц по Москве,
 * возврат — в месяц, когда оформлен.
 */
export async function loadMonthSales(container: MedusaContainer, settings: Settings, month: string, manualCosts: Record<string, number> = {}, mode: "salary" | "finance" = "salary"): Promise<Sales> {
  const ms: MoyskladModuleService = container.resolve(MOYSKLAD_MODULE)
  if (!ms.api.isConfigured()) throw new Error("МойСклад не подключён (нет MOYSKLAD_TOKEN)")
  const channels = await loadChannels(ms)
  const omskNow = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 7)
  const pre = await preorderProductsFor(container, month, omskNow)
  const brandOf = await brandLookup(container, pre.ids)
  const fin = mode === "finance"
  const { from, to } = fin ? msCalendarRange(month) : monthRange(month)
  const sales = emptySales()
  sales.cost_source = "report"
  if (pre.approx) sales.preorder_approx = true
  // Предзаказ в продажах — отгрузка (и возврат) по заказу, который хоть раз был предзаказом (ТЗ, п. 9.1).
  // Для зарплат не используется; заказы месяца загружаются раньше продаж, чтобы история была полной.
  const preorderOrders = new Set((await loadPreorderHistory(container))?.orders ?? [])
  if (fin) sales.preorder_by = "order"
  const noCost: NonNullable<Sales["no_cost_products"]> = {}
  // Возвраты берём и за следующий месяц — себестоимость тоже за оба
  let unitCosts = new Map<string, number>()
  try {
    unitCosts = await loadUnitCosts(ms, from, fin ? to : monthRange(addMonths(month, 1)).to)
  } catch {
    // нет прав на отчёты — останутся ручная и закупочная цена
  }
  let buyPrices: Map<string, BuyPrice> | null = null
  const byBuyPrice: NonNullable<Sales["buyprice_products"]> = {}

  const add = async (doc: Doc, sign: 1 | -1, sale: boolean, positions: Position[], entity: string) => {
    const href = doc.salesChannel?.meta.href ?? doc.demand?.salesChannel?.meta.href
    const channel = href ? channels.get(idFromHref(href) ?? "") ?? "" : ""
    const type: SaleType = typeOfChannel(settings, channel)
    let docSum = 0
    let items = 0
    let docCost = 0
    let hasPreorder = false
    const orderId = idFromHref(doc.customerOrder?.meta.href ?? doc.demand?.customerOrder?.meta.href ?? "") ?? ""
    const preorderDoc = fin ? !!orderId && preorderOrders.has(orderId) : false
    for (const p of positions) {
      if (!p.assortment) continue
      if (p.assortment.meta.type === "service") {
        // Услуги — только для «Финансов» (как выручка в отчёте МС «Прибыли и убытки»)
        sales.services = (sales.services ?? 0) + (sign * p.price * p.quantity * (1 - (p.discount ?? 0) / 100)) / 100
        continue
      }
      const sum = (p.price * p.quantity * (1 - (p.discount ?? 0) / 100)) / 100
      const info = brandOf(p.assortment)
      let unit = unitCosts.get(idFromHref(p.assortment.meta.href) ?? "") ?? unitCosts.get(info.product)
      if (!unit && manualCosts[info.product]) unit = manualCosts[info.product] * 100
      if (!unit) {
        buyPrices ??= await loadBuyPrices(ms).catch(() => new Map<string, BuyPrice>())
        const bp = buyPrices.get(info.product)
        if (bp) {
          unit = bp.rub
          // Себестоимость по закупочной цене из карточки — показываем отдельно (в т. ч. в валюте)
          if (sign > 0) {
            const x = (byBuyPrice[info.product] ??= { name: info.name, brand: info.brand, qty: 0, price: bp.value / 100, currency: bp.currency, rub: Math.round(bp.rub) / 100 })
            x.qty += p.quantity
          }
        }
      }
      const cost = ((unit ?? 0) * p.quantity) / 100
      if (!cost && sign > 0) {
        sales.no_cost_items += p.quantity
        const n = (noCost[info.product] ??= { name: info.name, brand: info.brand, qty: 0, revenue: 0 })
        n.qty += p.quantity
        n.revenue += sum
      }
      docSum += sum
      docCost += cost
      items += p.quantity
      const b = (sales.brands[info.brand] ??= { own: 0, partner: 0, wholesale: 0 })
      b[type] += sign * sum
      const bc = (sales.brand_cost ??= {})
      bc[info.brand] = (bc[info.brand] ?? 0) + sign * cost
      const pr = (sales.products[info.product] ??= { name: info.name, brand: info.brand, qty: 0, revenue: 0, cost: 0 })
      pr.qty += sign * p.quantity
      pr.revenue += sign * sum
      pr.cost += sign * cost
      if (sign < 0) {
        const rp = (sales.returned_products[info.product] ??= { name: info.name, brand: info.brand, qty: 0, revenue: 0, cost: 0 })
        rp.qty += p.quantity
        rp.revenue += sum
        sales.returned_brands[info.brand] = (sales.returned_brands[info.brand] ?? 0) + sum
      }
      if (fin ? preorderDoc : info.preorder) {
        hasPreorder = true
        sales.preorder.items += sign * p.quantity
        sales.preorder.revenue += sign * sum
        sales.preorder.cost += sign * cost
        const pp = ((sales.preorder_products ??= {})[info.product] ??= { name: info.name, brand: info.brand, qty: 0, revenue: 0, cost: 0 })
        pp.qty += sign * p.quantity
        pp.revenue += sign * sum
        pp.cost += sign * cost
      }
    }
    if (!docSum) return
    sales.by_type[type] += sign * docSum
    sales.cost[type] += sign * docCost
    sales.items[type] += sign * items
    if (sale) sales.docs[type]++
    if (sale && hasPreorder) sales.preorder.docs++
    if (sign < 0) sales.returns[type] += docSum
    // Розничные чеки и возвраты кассы без канала — это магазин
    const ch = channel || (entity.startsWith("retail") ? "Магазин (касса)" : "Без канала")
    sales.channels[ch] = (sales.channels[ch] ?? 0) + sign * docSum
    const cs = (sales.channel_stats[ch] ??= { type, docs: 0, items: 0, revenue: 0, cost: 0, return_docs: 0, return_items: 0, returns: 0 })
    cs.revenue += sign * docSum
    cs.cost += sign * docCost
    if (sale) { cs.docs++; cs.items += items } else { cs.return_docs++; cs.return_items += items; cs.returns += docSum }
    if (sale) sales.gross[type] += docSum
    else { sales.return_docs[type]++; sales.return_items[type] += items }
    if (sale && type === "own") {
      sales.own_docs++
      sales.own_items += items
    }
  }

  for (const src of SOURCES) {
    // С раскрытием позиций МС отдаёт не больше 100 документов за запрос
    // Возвраты — оформленные в этом и следующем месяце: возврат продажи этого месяца в следующем тоже наш
    const till = src.sign < 0 && !fin ? monthRange(addMonths(month, 1)).to : to
    for (let offset = 0; ; offset += 100) {
      const page = await ms.api.get<{ rows: Doc[]; meta: { size: number } }>(`entity/${src.entity}`, {
        filter: `moment>=${from};moment<${till};applicable=true`, expand: src.expand, limit: 100, offset,
      })
      for (const doc of page.rows) {
        if (!fin && src.sign < 0 && doc.moment && returnMonth(doc.moment, doc.demand?.moment) !== month) continue
        let rows = doc.positions?.rows ?? []
        // В документе больше позиций, чем вернулось раскрытыми, — догружаем все
        if (doc.positions?.meta && doc.positions.meta.size > rows.length) {
          rows = await ms.api.listAll<Position>(doc.positions.meta.href.replace(/^.*\/api\/remap\/1\.2\//, ""), { expand: "assortment" })
        }
        await add(doc, src.sign, src.sign > 0, rows, src.entity)
      }
      if (offset + 100 >= page.meta.size || !page.rows.length) break
    }
  }

  const r = (n: number) => Math.round(n)
  for (const t of Object.keys(sales.by_type) as SaleType[]) {
    sales.by_type[t] = r(sales.by_type[t])
    sales.returns[t] = r(sales.returns[t])
  }
  for (const b of Object.values(sales.brands)) for (const t of Object.keys(b) as SaleType[]) b[t] = r(b[t])
  for (const t of Object.keys(sales.cost) as SaleType[]) sales.cost[t] = r(sales.cost[t])
  for (const t of Object.keys(sales.gross) as SaleType[]) sales.gross[t] = r(sales.gross[t])
  for (const c of Object.values(sales.channel_stats)) { c.revenue = r(c.revenue); c.cost = r(c.cost); c.returns = r(c.returns) }
  for (const b of Object.keys(sales.returned_brands)) sales.returned_brands[b] = r(sales.returned_brands[b])
  sales.returned_products = Object.fromEntries(Object.entries(sales.returned_products)
    .map(([k, v]) => [k, { ...v, revenue: r(v.revenue) }] as const)
    .sort((a, b) => b[1].qty - a[1].qty || b[1].revenue - a[1].revenue).slice(0, 50))
  sales.preorder.revenue = r(sales.preorder.revenue)
  sales.preorder.cost = r(sales.preorder.cost)
  // Товары месяца: все проданные (для проверки партий без себестоимости), не больше 5000
  sales.products = Object.fromEntries(Object.entries(sales.products)
    .map(([k, v]) => [k, { ...v, revenue: r(v.revenue), cost: r(v.cost) }] as const)
    .sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 5000))
  for (const c of Object.keys(sales.channels)) sales.channels[c] = r(sales.channels[c])
  sales.services = r(sales.services ?? 0)
  if (Object.keys(byBuyPrice).length) sales.buyprice_products = byBuyPrice
  for (const v of Object.values(sales.preorder_products ?? {})) { v.revenue = r(v.revenue); v.cost = r(v.cost) }
  for (const b of Object.keys(sales.brand_cost ?? {})) sales.brand_cost![b] = r(sales.brand_cost![b])
  sales.no_cost_products = Object.fromEntries(Object.entries(noCost)
    .map(([k, v]) => [k, { ...v, revenue: r(v.revenue) }] as const)
    .sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 500))
  return sales
}
