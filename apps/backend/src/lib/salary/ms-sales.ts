import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { MOYSKLAD_MODULE } from "../../modules/moysklad"
import MoyskladModuleService from "../../modules/moysklad/service"
import { BrandMatcher, matchBrand } from "../catalog/brands"
import { BRAND_MODULE } from "../../modules/brand"
import { idFromHref } from "../moysklad/types"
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
  demand?: { moment?: string; salesChannel?: { meta: Meta } }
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
async function brandLookup(container: MedusaContainer) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "product", fields: ["external_id", "brand.name"], pagination: { take: 50000 } })
  const byMs = new Map<string, string>()
  for (const p of data as { external_id?: string | null; brand?: { name?: string } | null }[]) {
    if (p.external_id && p.brand?.name) byMs.set(p.external_id, p.brand.name)
  }
  let matchers: BrandMatcher[] = []
  try {
    const brands = await (container.resolve(BRAND_MODULE) as { listBrands: (f: object, c: object) => Promise<{ id: string; name: string; aliases: unknown }[]> }).listBrands({}, { take: 10000 })
    matchers = brands.map((b) => ({ key: b.id, name: b.name, aliases: (b.aliases as string[] | null) ?? [] }))
  } catch {
    // без справочника брендов — только товары сайта
  }
  const cache = new Map<string, string>()
  return (a: Position["assortment"]): string => {
    if (!a) return "Без бренда"
    const productId = a.meta.type === "variant" ? idFromHref(a.product?.meta.href ?? "") : idFromHref(a.meta.href)
    const known = productId ? byMs.get(productId) : undefined
    if (known) return known
    const name = a.name ?? ""
    if (!cache.has(name)) cache.set(name, matchBrand(name, matchers)?.brand.name ?? "Без бренда")
    return cache.get(name)!
  }
}

export async function loadMonthSales(container: MedusaContainer, settings: Settings, month: string): Promise<Sales> {
  const ms: MoyskladModuleService = container.resolve(MOYSKLAD_MODULE)
  if (!ms.api.isConfigured()) throw new Error("МойСклад не подключён (нет MOYSKLAD_TOKEN)")
  const channels = await loadChannels(ms)
  const brandOf = await brandLookup(container)
  const { from, to } = monthRange(month)
  const sales = emptySales()

  const add = (doc: Doc, sign: 1 | -1, sale: boolean, positions: Position[]) => {
    const href = doc.salesChannel?.meta.href ?? doc.demand?.salesChannel?.meta.href
    const channel = href ? channels.get(idFromHref(href) ?? "") ?? "" : ""
    const type: SaleType = typeOfChannel(settings, channel)
    let docSum = 0
    let items = 0
    for (const p of positions) {
      if (!p.assortment || p.assortment.meta.type === "service") continue
      const sum = (p.price * p.quantity * (1 - (p.discount ?? 0) / 100)) / 100
      docSum += sum
      items += p.quantity
      const brand = brandOf(p.assortment)
      const b = (sales.brands[brand] ??= { own: 0, partner: 0, wholesale: 0 })
      b[type] += sign * sum
    }
    if (!docSum) return
    sales.by_type[type] += sign * docSum
    if (sign < 0) sales.returns[type] += docSum
    const ch = channel || "Без канала"
    sales.channels[ch] = (sales.channels[ch] ?? 0) + sign * docSum
    if (sale && type === "own") {
      sales.own_docs++
      sales.own_items += items
    }
  }

  for (const src of SOURCES) {
    // С раскрытием позиций МС отдаёт не больше 100 документов за запрос
    // Возвраты — оформленные в этом и следующем месяце: возврат продажи этого месяца в следующем тоже наш
    const till = src.sign < 0 ? monthRange(addMonths(month, 1)).to : to
    for (let offset = 0; ; offset += 100) {
      const page = await ms.api.get<{ rows: Doc[]; meta: { size: number } }>(`entity/${src.entity}`, {
        filter: `moment>=${from};moment<${till};applicable=true`, expand: src.expand, limit: 100, offset,
      })
      for (const doc of page.rows) {
        if (src.sign < 0 && doc.moment && returnMonth(doc.moment, doc.demand?.moment) !== month) continue
        let rows = doc.positions?.rows ?? []
        // В документе больше позиций, чем вернулось раскрытыми, — догружаем все
        if (doc.positions?.meta && doc.positions.meta.size > rows.length) {
          rows = await ms.api.listAll<Position>(doc.positions.meta.href.replace(/^.*\/api\/remap\/1\.2\//, ""), { expand: "assortment" })
        }
        add(doc, src.sign, src.sign > 0, rows)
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
  for (const c of Object.keys(sales.channels)) sales.channels[c] = r(sales.channels[c])
  return sales
}
