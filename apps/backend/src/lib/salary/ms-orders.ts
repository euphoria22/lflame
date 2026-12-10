import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { MOYSKLAD_MODULE } from "../../modules/moysklad"
import MoyskladModuleService from "../../modules/moysklad/service"
import { idFromHref } from "../moysklad/types"
import { SaleType, Settings, typeOfChannel } from "./calc"
import { loadChannels, monthRange } from "./ms-sales"

/**
 * Заказы покупателей из МойСклада для «Финансов» (только владелец, на зарплату не влияют). Только чтение.
 * Берутся заказы, созданные в месяце (по Омску); «не отгружено» — сумма заказа минус отгруженное на сейчас.
 * Отменённые — по названию статуса («Отменён», «Отказ»…): в «не отгружено» не входят.
 */

type Meta = { href: string; type?: string }
type Order = {
  name: string
  moment: string
  sum: number
  shippedSum?: number
  payedSum?: number
  state?: { name?: string }
  salesChannel?: { meta: Meta }
  positions?: { rows?: { quantity: number; shipped?: number; assortment?: { meta: Meta; product?: { meta: Meta } } }[] }
}

export type OpenOrder = { name: string; moment: string; channel: string; state: string; sum: number; shipped: number; payed: number; preorder: boolean }
type Group = { docs: number; sum: number; shipped: number; unshipped: number }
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
const group = (): Group => ({ docs: 0, sum: 0, shipped: 0, unshipped: 0 })

export async function loadMonthOrders(container: MedusaContainer, settings: Settings, month: string): Promise<Orders> {
  const ms: MoyskladModuleService = container.resolve(MOYSKLAD_MODULE)
  if (!ms.api.isConfigured()) throw new Error("МойСклад не подключён (нет MOYSKLAD_TOKEN)")
  const channels = await loadChannels(ms)
  // Товары с отметкой «Предзаказ» на сайте (id товара МС)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "product", fields: ["external_id", "metadata"], pagination: { take: 50000 } })
  const preorderIds = new Set((data as { external_id?: string | null; metadata?: Record<string, unknown> | null }[])
    .filter((p) => p.external_id && p.metadata?.preorder).map((p) => p.external_id!))

  const { from, to } = monthRange(month)
  const out: Orders = { total: group(), cancelled: { docs: 0, sum: 0 }, preorder: group(), by_state: [], by_channel: [], open: [] }
  const states = new Map<string, Orders["by_state"][number]>()
  const chans = new Map<string, Orders["by_channel"][number]>()
  const addTo = (g: Group, sum: number, shipped: number, unshipped: number) => {
    g.docs++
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
      const href = o.salesChannel?.meta.href
      const channel = (href ? channels.get(idFromHref(href) ?? "") : "") || "Без канала"
      const preorder = (o.positions?.rows ?? []).some((p) => {
        const a = p.assortment
        if (!a) return false
        const id = a.meta.type === "variant" ? idFromHref(a.product?.meta.href ?? "") : idFromHref(a.meta.href)
        return !!id && preorderIds.has(id)
      })

      let st = states.get(stateName)
      if (!st) states.set(stateName, (st = { name: stateName, cancelled, ...group() }))
      addTo(st, sum, shipped, unshipped)
      if (cancelled) {
        out.cancelled.docs++
        out.cancelled.sum += sum
        continue
      }
      addTo(out.total, sum, shipped, unshipped)
      let ch = chans.get(channel)
      if (!ch) chans.set(channel, (ch = { name: channel, type: typeOfChannel(settings, channel === "Без канала" ? "" : channel), ...group() }))
      addTo(ch, sum, shipped, unshipped)
      if (preorder) addTo(out.preorder, sum, shipped, unshipped)
      if (unshipped > 0) {
        out.open.push({ name: o.name, moment: o.moment, channel, state: stateName, sum, shipped, payed: (o.payedSum ?? 0) / 100, preorder })
      }
    }
    if (offset + 100 >= page.meta.size || !page.rows.length) break
  }

  const r = (g: Group) => { g.sum = Math.round(g.sum); g.shipped = Math.round(g.shipped); g.unshipped = Math.round(g.unshipped) }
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
