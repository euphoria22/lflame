import { MedusaContainer } from "@medusajs/framework/types"
import { MOYSKLAD_MODULE } from "../../modules/moysklad"
import MoyskladModuleService from "../../modules/moysklad/service"
import { idFromHref } from "../moysklad/types"
import { loadCurrencies } from "./ms-sales"

/**
 * Где у товара нулевая себестоимость: оприходования и приёмки МС с этим товаром (и его модификациями)
 * и цена товара в каждом документе. Только чтение МС — для «Финансов» (только владелец).
 */

/** price — в валюте документа (currency), price_rub — в рублях по курсу документа */
export type Receipt = { type: "enter" | "supply"; id: string; name: string; moment: string; price: number; currency: string; price_rub: number; quantity: number; url: string }

const LABEL = { enter: "Оприходование", supply: "Приёмка" } as const
const BASE = "https://api.moysklad.ru/api/remap/1.2"

export async function productReceipts(container: MedusaContainer, productId: string): Promise<Receipt[]> {
  if (!/^[0-9a-f-]{36}$/.test(productId)) throw new Error("Неверный товар")
  const ms: MoyskladModuleService = container.resolve(MOYSKLAD_MODULE)
  if (!ms.api.isConfigured()) throw new Error("МойСклад не подключён (нет MOYSKLAD_TOKEN)")
  const variants = await ms.api.listAll<{ id: string }>("entity/variant", { filter: `productid=${productId}` }).catch(() => [])
  const hrefs = [`${BASE}/entity/product/${productId}`, ...variants.map((v) => `${BASE}/entity/variant/${v.id}`)]
  const ids = new Set([productId, ...variants.map((v) => v.id)])

  const currencies = await loadCurrencies(ms).catch(() => new Map())
  type D = { type: "enter" | "supply"; id: string; name: string; moment: string; currency: string; rate: number }
  const docs = new Map<string, D>()
  for (const type of ["enter", "supply"] as const) {
    for (const href of hrefs) {
      const page = await ms.api.get<{ rows: { id: string; name: string; moment: string; rate?: { value?: number; currency?: { meta: { href: string } } } }[] }>(`entity/${type}`, {
        filter: `assortment=${href}`, order: "moment,desc", limit: 20,
      })
      for (const d of page.rows) {
        // Курс документа: рублей за единицу валюты (у рублёвого документа — 1)
        const cur = currencies.get(idFromHref(d.rate?.currency?.meta.href ?? "") ?? "")
        const foreign = !!cur && !cur.default
        docs.set(`${type}:${d.id}`, {
          type, id: d.id, name: d.name, moment: d.moment,
          currency: foreign ? cur.isoCode || cur.name : "RUB", rate: foreign ? d.rate?.value || cur.rate || 1 : 1,
        })
      }
    }
  }

  const out: Receipt[] = []
  const list = [...docs.values()].sort((a, b) => b.moment.localeCompare(a.moment)).slice(0, 15)
  for (const d of list) {
    const rows = await ms.api.listAll<{ price: number; quantity: number; assortment?: { meta: { href: string } } }>(`entity/${d.type}/${d.id}/positions`)
    for (const r of rows) {
      if (!ids.has(idFromHref(r.assortment?.meta.href ?? "") ?? "")) continue
      out.push({
        type: d.type, id: d.id, moment: d.moment, name: `${LABEL[d.type]} № ${d.name}`,
        price: r.price / 100, currency: d.currency, price_rub: Math.round((r.price / 100) * d.rate * 100) / 100, quantity: r.quantity,
        url: `https://online.moysklad.ru/app/#${d.type}/edit?id=${d.id}`,
      })
    }
  }
  // Сначала документы с нулевой ценой — их и нужно исправить
  return out.sort((a, b) => (a.price === 0 ? 0 : 1) - (b.price === 0 ? 0 : 1) || b.moment.localeCompare(a.moment))
}

/** Партия без себестоимости: документ поступления, где у товара цена 0 */
export type ZeroBatch = { type: "enter" | "supply"; id: string; name: string; moment: string; quantity: number; url: string }
export type ZeroIndex = { fetched_at: string; products: Record<string, ZeroBatch[]> }

type DocRow = {
  id: string; name: string; moment: string
  positions?: { rows?: { price: number; quantity: number; assortment?: { meta: { href: string; type?: string }; product?: { meta: { href: string } } } }[]; meta?: { size: number; href: string } }
}

/**
 * Все оприходования и приёмки МС: какие товары хоть в одной партии поступили с ценой 0.
 * Тогда средняя себестоимость у МС занижена, а маржа завышена. Только чтение; занимает несколько минут.
 */
export async function scanZeroCost(container: MedusaContainer): Promise<ZeroIndex> {
  const ms: MoyskladModuleService = container.resolve(MOYSKLAD_MODULE)
  if (!ms.api.isConfigured()) throw new Error("МойСклад не подключён (нет MOYSKLAD_TOKEN)")
  const products: ZeroIndex["products"] = {}
  for (const type of ["enter", "supply"] as const) {
    for (let offset = 0; ; offset += 100) {
      const page = await ms.api.get<{ rows: DocRow[]; meta: { size: number } }>(`entity/${type}`, {
        filter: "applicable=true", expand: "positions.assortment", limit: 100, offset,
      })
      for (const d of page.rows) {
        let rows = d.positions?.rows ?? []
        if (d.positions?.meta && d.positions.meta.size > rows.length) {
          rows = await ms.api.listAll(d.positions.meta.href.replace(/^.*\/api\/remap\/1\.2\//, ""), { expand: "assortment" })
        }
        const zero = new Map<string, number>()
        for (const r of rows) {
          if (r.price > 0 || !r.assortment || r.assortment.meta.type === "service") continue
          const pid = r.assortment.meta.type === "variant" ? idFromHref(r.assortment.product?.meta.href ?? "") : idFromHref(r.assortment.meta.href)
          if (pid) zero.set(pid, (zero.get(pid) ?? 0) + r.quantity)
        }
        for (const [pid, quantity] of zero) {
          (products[pid] ??= []).push({
            type, id: d.id, name: `${LABEL[type]} № ${d.name}`, moment: d.moment, quantity,
            url: `https://online.moysklad.ru/app/#${type}/edit?id=${d.id}`,
          })
        }
      }
      if (offset + 100 >= page.meta.size || !page.rows.length) break
    }
  }
  return { fetched_at: new Date().toISOString(), products }
}
