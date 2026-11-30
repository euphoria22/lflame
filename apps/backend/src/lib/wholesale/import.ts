import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { MOYSKLAD_MODULE } from "../../modules/moysklad"
import MoyskladModuleService from "../../modules/moysklad/service"
import { loadWholesaleBase } from "./catalog"
import { getConfig, PartnerRow, rulesFor, ws } from "./core"
import { wholesalePrice } from "./pricing"

/**
 * Старые заказы партнёра из МоегоСклада → дроп-заказы на сайте, чтобы они были в расчётах и статистике.
 * Берём «Заказы покупателей» с каналом продаж партнёра за период. Цена в МС — то, что заплатил покупатель (розница);
 * цена партнёра считается по его правилу «только дроп» от этой розницы. Уже загруженные (по id заказа в МС) пропускаем.
 * Загруженные заказы помечены imported: сайт их в МС не меняет и правки оттуда не забирает.
 */
type MsRow = { id: string; meta: { href: string }; name: string }
type MsOrder = {
  id: string; name: string; moment: string; sum: number; shippedSum?: number; applicable?: boolean; description?: string
  agent?: { meta: { href: string } }
}
type MsPos = { quantity: number; price: number; discount?: number; assortment: { meta: { href: string } } }
type MsAgent = { name?: string; phone?: string; email?: string }

const API = "https://api.moysklad.ru/api/remap/1.2"
const key = (href: string) => {
  const parts = href.split("?")[0].split("/")
  return `${parts[parts.length - 2]}:${parts[parts.length - 1]}`
}
const byName = <T extends { name: string }>(rows: T[], name: string) => {
  const n = (x: string) => x.toLowerCase().replace(/\s+/g, "")
  return rows.find((r) => r.name === name) ?? rows.find((r) => n(r.name) === n(name))
}

export type ImportOptions = { from: string; to: string; deferred: boolean; settled: boolean }

export async function importPartnerOrders(container: MedusaContainer, partner: PartnerRow, o: ImportOptions) {
  const ms: MoyskladModuleService = container.resolve(MOYSKLAD_MODULE)
  if (!ms.api.isConfigured()) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "МойСклад не подключён на сервере")
  const channelName = partner.ms_channel?.trim() || partner.company
  const channel = byName(await ms.api.listAll<MsRow>("entity/saleschannel"), channelName)
  if (!channel) throw new MedusaError(MedusaError.Types.NOT_FOUND, `В МоёмСкладе нет канала продаж «${channelName}» — впишите точное название в условиях дропа партнёра`)

  const orders = await ms.api.listAll<MsOrder>("entity/customerorder", {
    filter: `salesChannel=${API}/entity/saleschannel/${channel.id};moment>=${o.from} 00:00:00;moment<=${o.to} 23:59:59;applicable=true`,
    order: "moment,asc",
  })
  const svc = ws(container)
  const existing = new Set((await svc.listWholesaleOrders({ partner_id: partner.id }, { take: 100000, select: ["ms_order_id"] })).map((x) => x.ms_order_id).filter(Boolean))
  const fresh = orders.filter((x) => !existing.has(x.id))

  const [base, rules, cfg] = await Promise.all([loadWholesaleBase(container), rulesFor(container, partner.id), getConfig(container)])
  const byMs = new Map<string, { p: (typeof base)[number]; v: (typeof base)[number]["variants"][number] }>(base.flatMap((p) => p.variants.filter((v) => v.ms_id).map((v) => [`${v.ms_type}:${v.ms_id}`, { p, v }] as [string, { p: typeof p; v: typeof v }])))
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const agents = new Map<string, MsAgent>()
  let created = 0, skippedEmpty = 0
  for (const x of fresh) {
    const positions = await ms.api.listAll<MsPos>(`entity/customerorder/${x.id}/positions`)
    if (!positions.length) { skippedEmpty++; continue }
    const items = positions.map((pos) => {
      const k = key(pos.assortment.meta.href)
      const hit = byMs.get(k)
      // Цена в МС — с учётом скидки позиции; это розница, которую заплатил покупатель
      const retail = Math.round((pos.price / 100) * (1 - (pos.discount ?? 0) / 100) * 100) / 100
      const drop = hit
        ? wholesalePrice({ retail, cost: hit.p.cost, brand: hit.p.brand?.handle ?? null, category: hit.p.category?.handle ?? null, preorder: hit.p.preorder }, partner.id, rules, cfg, "dropship").cash
        : retail
      return {
        variant_id: hit?.v.id ?? null, product_id: hit?.p.id ?? null, handle: hit?.p.handle ?? null,
        title: hit?.p.title ?? "Позиция из МоегоСклада", brand: hit?.p.brand?.name ?? null, size: hit?.v.size ?? null,
        sku: hit?.v.sku ?? null, image: hit?.p.images[0] ?? null, qty: Math.round(pos.quantity), price: drop, retail_price: retail, ms_assortment: k,
      }
    })
    let agent: MsAgent = {}
    const aHref = x.agent?.meta.href
    if (aHref) {
      if (!agents.has(aHref)) agents.set(aHref, await ms.api.get<MsAgent>(`entity/counterparty/${aHref.split("/").pop()}`).catch(() => ({})))
      agent = agents.get(aHref)!
    }
    const shipped = (x.shippedSum ?? 0) > 0
    const at = new Date(x.moment.replace(" ", "T"))
    const next = Number((await pg.raw(`select coalesce(max(number), 1000) + 1 as n from wholesale_order`)).rows[0].n)
    const order = await svc.createWholesaleOrders({
      number: next, partner_id: partner.id, kind: "dropship", status: shipped ? "shipped" : "approved", payment: "cash",
      comment: x.description?.slice(0, 2000) || null, partner_ref: x.name,
      total: Math.round(items.reduce((a, i) => a + i.qty * i.price, 0) * 100) / 100, units: items.reduce((a, i) => a + i.qty, 0),
      recipient: { name: agent.name ?? "", phone: agent.phone ?? "", email: agent.email ?? null } as never, shipping: "own",
      deferred: o.deferred, from_site: o.deferred, imported: true, ms_order_id: x.id,
      shipped_at: shipped ? at : null, paid_at: o.settled || !o.deferred ? at : null, settled_at: o.settled ? new Date() : null,
      history: [{ at: new Date().toISOString(), who: "МойСклад", text: `Загружен из МоегоСклада: заказ ${x.name} от ${at.toLocaleDateString("ru-RU")}${o.settled ? ", уже рассчитан" : ""}` }] as never,
    })
    await svc.createWholesaleOrderItems(items.map((i) => ({ ...i, order_id: order.id })))
    created++
  }
  return { found: orders.length, already: orders.length - fresh.length, created, empty: skippedEmpty, channel: channel.name }
}
