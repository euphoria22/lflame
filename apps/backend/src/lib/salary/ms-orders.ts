import { MedusaContainer } from "@medusajs/framework/types"
import { MOYSKLAD_MODULE } from "../../modules/moysklad"
import MoyskladModuleService from "../../modules/moysklad/service"
import { idFromHref } from "../moysklad/types"
import { SaleType, Settings, typeOfChannel } from "./calc"
import { loadPreorderHistory, notePreorders, preorderProductsFor } from "./preorder-history"
import { loadChannels, msCalendarRange } from "./ms-sales"

/**
 * Заказы покупателей из МойСклада для «Финансов» (только владелец, на зарплату не влияют). Только чтение.
 * Берутся заказы, созданные в календарном месяце (по Москве, как отчёты МС); «не отгружено» — сумма заказа минус отгруженное на сейчас.
 * Отменённые — по названию статуса («Отменён», «Отказ»…): в «не отгружено» не входят.
 * Предзаказ — заказ со статусом, где есть слово «предзаказ», или с товаром, отмеченным «Предзаказ» на сайте в этом месяце.
 * Заказ, хоть раз бывший предзаказом, запоминается и остаётся предзаказом и после отгрузки (preorder-history.ts).
 */

type Meta = { href: string; type?: string }
type Order = {
  id: string
  name: string
  moment: string
  sum: number
  shippedSum?: number
  payedSum?: number
  state?: { name?: string }
  salesChannel?: { meta: Meta }
  positions?: { rows?: { quantity: number; shipped?: number; price?: number; discount?: number; assortment?: { meta: Meta; name?: string; product?: { meta: Meta } } }[] }
}

/** Неотгруженная позиция заказа: id товара МС (у модификации — id товара), сколько штук ещё не отгружено и на какую сумму */
export type OpenItem = { id: string; name: string; qty: number; sum: number }
export type OpenOrder = { id: string; name: string; moment: string; channel: string; state: string; sum: number; shipped: number; payed: number; preorder: boolean; items?: OpenItem[] }
/** prepaid — оплачено, но ещё не отгружено (деньги покупателей, товар ещё не выдан) */
type Group = { docs: number; sum: number; shipped: number; unshipped: number; prepaid?: number }
export type Orders = {
  total: Group
  cancelled: { docs: number; sum: number }
  preorder: Group
  by_state: (Group & { name: string; cancelled: boolean })[]
  by_channel: (Group & { name: string; type: SaleType })[]
  /** Неотгруженные заказы месяца (без отменённых), сначала старые */
  open: OpenOrder[]
}

const CANCELLED = /отмен|отказ|cancel/i
const group = (): Group => ({ docs: 0, sum: 0, shipped: 0, unshipped: 0, prepaid: 0 })

export async function loadMonthOrders(container: MedusaContainer, settings: Settings, month: string): Promise<Orders> {
  const ms: MoyskladModuleService = container.resolve(MOYSKLAD_MODULE)
  if (!ms.api.isConfigured()) throw new Error("МойСклад не подключён (нет MOYSKLAD_TOKEN)")
  const channels = await loadChannels(ms)
  // Товары, которые были предзаказом в этом месяце, и заказы, которые хоть раз были предзаказом (история)
  const omskNow = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 7)
  const { ids: preorderIds } = await preorderProductsFor(container, month, omskNow)
  const wasPreorder = new Set((await loadPreorderHistory(container))?.orders ?? [])
  const seenPreorder: string[] = []

  const { from, to } = msCalendarRange(month)
  const out: Orders = { total: group(), cancelled: { docs: 0, sum: 0 }, preorder: group(), by_state: [], by_channel: [], open: [] }
  const states = new Map<string, Orders["by_state"][number]>()
  const chans = new Map<string, Orders["by_channel"][number]>()
  const addTo = (g: Group, sum: number, shipped: number, unshipped: number, prepaid = 0) => {
    g.docs++
    g.prepaid = (g.prepaid ?? 0) + prepaid
    g.sum += sum
    g.shipped += shipped
    g.unshipped += unshipped
  }

  for (let offset = 0; ; offset += 100) {
    const page = await ms.api.get<{ rows: Order[]; meta: { size: number } }>("entity/customerorder", {
      filter: `moment>=${from};moment<${to};applicable=true`, expand: "state,positions.assortment", limit: 100, offset,
    })
    for (const o of page.rows) {
      const sum = o.sum / 100
      const shipped = Math.min(sum, (o.shippedSum ?? 0) / 100)
      const stateName = o.state?.name ?? "Без статуса"
      const cancelled = CANCELLED.test(stateName)
      const unshipped = cancelled ? 0 : Math.max(0, sum - shipped)
      const payed = (o.payedSum ?? 0) / 100
      const prepaid = cancelled ? 0 : Math.max(0, Math.min(payed, sum) - shipped)
      const href = o.salesChannel?.meta.href
      const channel = (href ? channels.get(idFromHref(href) ?? "") : "") || "Без канала"
      const preorder = wasPreorder.has(o.id) || /предзаказ|pre-?order/i.test(stateName) || (o.positions?.rows ?? []).some((p) => {
        const a = p.assortment
        if (!a) return false
        const id = a.meta.type === "variant" ? idFromHref(a.product?.meta.href ?? "") : idFromHref(a.meta.href)
        return !!id && preorderIds.has(id)
      })

      if (preorder && !wasPreorder.has(o.id)) seenPreorder.push(o.id)
      let st = states.get(stateName)
      if (!st) states.set(stateName, (st = { name: stateName, cancelled, ...group() }))
      addTo(st, sum, shipped, unshipped, prepaid)
      if (cancelled) {
        out.cancelled.docs++
        out.cancelled.sum += sum
        continue
      }
      addTo(out.total, sum, shipped, unshipped, prepaid)
      let ch = chans.get(channel)
      if (!ch) chans.set(channel, (ch = { name: channel, type: typeOfChannel(settings, channel === "Без канала" ? "" : channel), ...group() }))
      addTo(ch, sum, shipped, unshipped, prepaid)
      if (preorder) addTo(out.preorder, sum, shipped, unshipped, prepaid)
      if (unshipped > 0) {
        const items: OpenItem[] = []
        for (const p of o.positions?.rows ?? []) {
          const left = p.quantity - (p.shipped ?? 0)
          const a = p.assortment
          if (left <= 0 || !a) continue
          const id = (a.meta.type === "variant" ? idFromHref(a.product?.meta.href ?? "") : idFromHref(a.meta.href)) ?? ""
          if (a.meta.type === "service") continue
          const unit = ((p.price ?? 0) / 100) * (1 - (p.discount ?? 0) / 100)
          items.push({ id, name: a.name ?? "Без названия", qty: left, sum: Math.round(unit * left) })
        }
        out.open.push({ id: o.id, name: o.name, moment: o.moment, channel, state: stateName, sum, shipped, payed, preorder, items })
      }
    }
    if (offset + 100 >= page.meta.size || !page.rows.length) break
  }

  if (seenPreorder.length) await notePreorders(container, month, new Set(), seenPreorder)
  const r = (g: Group) => { g.prepaid = Math.round(g.prepaid ?? 0); g.sum = Math.round(g.sum); g.shipped = Math.round(g.shipped); g.unshipped = Math.round(g.unshipped) }
  r(out.total)
  r(out.preorder)
  out.cancelled.sum = Math.round(out.cancelled.sum)
  out.by_state = [...states.values()].sort((a, b) => b.sum - a.sum)
  out.by_channel = [...chans.values()].sort((a, b) => b.sum - a.sum)
  out.by_state.forEach(r)
  out.by_channel.forEach(r)
  out.open = out.open.sort((a, b) => a.moment.localeCompare(b.moment)).slice(0, 300)
  return out
}
