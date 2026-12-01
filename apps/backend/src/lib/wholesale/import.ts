import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { MOYSKLAD_MODULE } from "../../modules/moysklad"
import MoyskladModuleService from "../../modules/moysklad/service"
import { loadWholesaleBase } from "./catalog"
import { getConfig, PartnerRow, rulesFor, ws } from "./core"
import { wholesalePrice } from "./pricing"

/**
 * Старые заказы партнёра из МоегоСклада → дроп-заказы на сайте, чтобы они были в расчётах и статистике.
 * Берём «Заказы покупателей» с каналом продаж партнёра за период, а состав — по ОТГРУЗКАМ заказа:
 * отгружено минус возвраты покупателя к этим отгрузкам (вернули одно худи из четырёх и дозаказали другой размер —
 * в расчёте 3 + 1). Заказ без отгрузок (предзаказ в пути) — по позициям заказа, со статусом «принят».
 * Цена в МС — то, что заплатил покупатель (розница); цена партнёра — по его правилу «только дроп» от этой розницы.
 * Уже загруженные пропускаем, а с «обновить загруженные» — пересчитываем состав (номер и отметки расчёта остаются).
 * Загруженные заказы помечены imported: сайт их в МС не меняет и правки оттуда не забирает.
 */
type Meta = { meta: { href: string } }
type MsRow = { id: string; meta: { href: string }; name: string }
type MsOrder = {
  id: string; name: string; moment: string; sum: number; applicable?: boolean; description?: string
  agent?: Meta; demands?: Meta[]
}
type MsDoc = { id: string; name: string; moment: string; applicable?: boolean; returns?: Meta[] }
type MsPos = { quantity: number; price: number; discount?: number; assortment: Meta & { name?: string } }
type MsAgent = { name?: string; phone?: string; email?: string }

const API = "https://api.moysklad.ru/api/remap/1.2"
const key = (href: string) => {
  const parts = href.split("?")[0].split("/")
  return `${parts[parts.length - 2]}:${parts[parts.length - 1]}`
}
const idOf = (m: Meta) => m.meta.href.split("?")[0].split("/").pop()!
const byName = <T extends { name: string }>(rows: T[], name: string) => {
  const n = (x: string) => x.toLowerCase().replace(/\s+/g, "")
  return rows.find((r) => r.name === name) ?? rows.find((r) => n(r.name) === n(name))
}
/** Цена позиции с учётом скидки, ₽ */
const unit = (pos: MsPos) => Math.round((pos.price / 100) * (1 - (pos.discount ?? 0) / 100) * 100) / 100

export type Line = { key: string; retail: number; qty: number; returned: number }

/**
 * Отгружено минус возвращено: строки по товару и цене. Возврат списывается сначала со строки той же цены,
 * потом с любой строки того же товара. Возврат без отгрузки (чужой товар) пропускается.
 */
export function netLines(shipped: { key: string; retail: number; qty: number }[], returned: { key: string; retail: number; qty: number }[]): Line[] {
  const lines: Line[] = []
  for (const s of shipped) {
    const same = lines.find((l) => l.key === s.key && l.retail === s.retail)
    if (same) same.qty += s.qty
    else lines.push({ key: s.key, retail: s.retail, qty: s.qty, returned: 0 })
  }
  for (const r of returned) {
    let left = r.qty
    const order = [...lines.filter((l) => l.key === r.key && l.retail === r.retail), ...lines.filter((l) => l.key === r.key && l.retail !== r.retail)]
    for (const l of order) {
      if (left <= 0) break
      const take = Math.min(left, l.qty - l.returned)
      l.returned += take
      left -= take
    }
  }
  return lines
}

export type ImportOptions = { from: string; to: string; deferred: boolean; settled: boolean; refresh?: boolean }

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
  const mine = (await svc.listWholesaleOrders({ partner_id: partner.id }, { take: 100000, select: ["id", "ms_order_id", "imported", "settled_at", "paid_at", "history"] }))
    .filter((x) => x.ms_order_id)
  const byMsId = new Map(mine.map((x) => [x.ms_order_id as string, x]))
  // Заказы, созданные на сайте, не трогаем никогда; загруженные — только с «обновить»
  const todo = orders.filter((x) => { const ex = byMsId.get(x.id); return !ex || (o.refresh && ex.imported) })

  const [base, rules, cfg] = await Promise.all([loadWholesaleBase(container), rulesFor(container, partner.id), getConfig(container)])
  const byMs = new Map<string, { p: (typeof base)[number]; v: (typeof base)[number]["variants"][number] }>(base.flatMap((p) => p.variants.filter((v) => v.ms_id).map((v) => [`${v.ms_type}:${v.ms_id}`, { p, v }] as [string, { p: typeof p; v: typeof v }])))
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const agents = new Map<string, MsAgent>()
  const offSite = new Map<string, { variant_id: string; size: string; sku: string | null; product_id: string; title: string; handle: string; thumbnail: string | null }>()
  // Название позиции из МС — если товара уже нет на сайте (снят с продажи, архив), показываем его, а не «позиция из МС»
  const names = new Map<string, string>()
  const toRow = (pos: MsPos) => {
    const k = key(pos.assortment.meta.href)
    if (pos.assortment.name) names.set(k, pos.assortment.name)
    return { key: k, retail: unit(pos), qty: Math.round(pos.quantity) }
  }
  const positions = (path: string) => ms.api.listAll<MsPos>(path, { expand: "assortment" })
  let created = 0, updated = 0, skippedEmpty = 0, withReturns = 0, preorders = 0
  for (const x of todo) {
    // Отгрузки заказа (проведённые) и возвраты к ним
    const demands: MsDoc[] = []
    // В списке заказов ссылки на отгрузки обычно есть; если нет — читаем заказ целиком
    const links = x.demands ?? (await ms.api.get<MsOrder>(`entity/customerorder/${x.id}`)).demands ?? []
    for (const d of links) {
      const doc = await ms.api.get<MsDoc>(`entity/demand/${idOf(d)}`)
      if (doc.applicable !== false) demands.push(doc)
    }
    const shipped: ReturnType<typeof toRow>[] = []
    const returned: ReturnType<typeof toRow>[] = []
    let returnsCount = 0
    for (const d of demands) {
      shipped.push(...(await positions(`entity/demand/${d.id}/positions`)).map(toRow))
      for (const r of d.returns ?? []) {
        const doc = await ms.api.get<MsDoc>(`entity/salesreturn/${idOf(r)}`)
        if (doc.applicable === false) continue
        returnsCount++
        returned.push(...(await positions(`entity/salesreturn/${doc.id}/positions`)).map(toRow))
      }
    }
    const isShipped = demands.length > 0
    // Без отгрузок — предзаказ: состав по позициям заказа
    const all = isShipped ? netLines(shipped, returned) : netLines((await positions(`entity/customerorder/${x.id}/positions`)).map(toRow), [])
    // Услуги (доставка и т. п.) — не товар: в сумму доставки заказа
    const delivery = Math.round(all.filter((l) => l.key.startsWith("service:")).reduce((a, l) => a + (l.qty - l.returned) * l.retail, 0) * 100) / 100
    const lines = all.filter((l) => !l.key.startsWith("service:"))
    // Товары, которых нет в каталоге сайта сейчас (сняты с продажи) — ищем среди всех товаров сайта по id в МС
    const missing = lines.filter((l) => !byMs.has(l.key)).map((l) => l.key.split(":")[1])
    if (missing.length) {
      const rows = (await pg.raw(
        `select v.id as variant_id, v.title as size, v.sku, v.metadata->>'moysklad_id' as ms_id, p.id as product_id, p.title, p.handle, p.thumbnail
           from product_variant v join product p on p.id = v.product_id
          where v.deleted_at is null and v.metadata->>'moysklad_id' in (${missing.map(() => "?").join(",")})`, missing)).rows as { variant_id: string; size: string; sku: string | null; ms_id: string; product_id: string; title: string; handle: string; thumbnail: string | null }[]
      for (const r of rows) offSite.set(r.ms_id, r)
    }
    if (!lines.length) { skippedEmpty++; continue }
    if (returnsCount) withReturns++
    if (!isShipped) preorders++

    const items = lines.map((l) => {
      const hit = byMs.get(l.key)
      const off = hit ? undefined : offSite.get(l.key.split(":")[1])
      const drop = hit
        ? wholesalePrice({ retail: l.retail, cost: hit.v.cost, brand: hit.p.brand?.handle ?? null, category: hit.p.category?.handle ?? null, preorder: hit.p.preorder }, partner.id, rules, cfg, "dropship").cash
        // Товара нет в каталоге — цена по общему правилу партнёра (без бренда и себестоимости)
        : wholesalePrice({ retail: l.retail, cost: null, brand: null, category: null }, partner.id, rules, cfg, "dropship").cash
      return {
        variant_id: hit?.v.id ?? off?.variant_id ?? null, product_id: hit?.p.id ?? off?.product_id ?? null, handle: hit?.p.handle ?? off?.handle ?? null,
        title: hit?.p.title ?? off?.title ?? names.get(l.key) ?? "Позиция из МоегоСклада", brand: hit?.p.brand?.name ?? null, size: hit?.v.size ?? off?.size ?? null,
        sku: hit?.v.sku ?? off?.sku ?? null, image: hit?.p.images[0] ?? off?.thumbnail ?? null, qty: l.qty, returned_qty: l.returned, price: drop, retail_price: l.retail, ms_assortment: l.key,
      }
    })
    const total = Math.round(items.reduce((a, i) => a + i.qty * i.price, 0) * 100) / 100
    const returnedTotal = Math.round(items.reduce((a, i) => a + i.returned_qty * i.price, 0) * 100) / 100
    const at = new Date(x.moment.replace(" ", "T"))
    const shippedAt = isShipped ? new Date(demands.map((d) => d.moment).sort()[0].replace(" ", "T")) : null
    const what = `${isShipped ? `отгрузок ${demands.length}` : "отгрузок нет — предзаказ"}${returnsCount ? `, возвратов ${returnsCount}` : ""}`
    const money = {
      status: (isShipped ? "shipped" : "approved") as "shipped" | "approved",
      total, units: items.reduce((a, i) => a + i.qty - i.returned_qty, 0), returned_total: returnedTotal, shipped_at: shippedAt, delivery_cost: delivery,
    }

    const ex = byMsId.get(x.id)
    if (ex) {
      // Пересчёт загруженного: состав и суммы заново, номер и отметки расчёта/оплаты — как были
      const old = await svc.listWholesaleOrderItems({ order_id: ex.id }, { take: 10000, select: ["id"] })
      if (old.length) await svc.deleteWholesaleOrderItems(old.map((i) => i.id))
      await svc.updateWholesaleOrders({
        id: ex.id, ...money,
        history: [...((ex.history as unknown as unknown[]) ?? []), { at: new Date().toISOString(), who: "МойСклад", text: `Пересчитан по отгрузкам: ${what}` }] as never,
      })
      await svc.createWholesaleOrderItems(items.map((i) => ({ ...i, order_id: ex.id })))
      updated++
      continue
    }
    let agent: MsAgent = {}
    const aHref = x.agent?.meta.href
    if (aHref) {
      if (!agents.has(aHref)) agents.set(aHref, await ms.api.get<MsAgent>(`entity/counterparty/${aHref.split("/").pop()}`).catch(() => ({})))
      agent = agents.get(aHref)!
    }
    const next = Number((await pg.raw(`select coalesce(max(number), 1000) + 1 as n from wholesale_order`)).rows[0].n)
    const order = await svc.createWholesaleOrders({
      number: next, partner_id: partner.id, kind: "dropship", payment: "cash", ...money,
      comment: x.description?.slice(0, 2000) || null, partner_ref: x.name,
      recipient: { name: agent.name ?? "", phone: agent.phone ?? "", email: agent.email ?? null } as never, shipping: "own",
      deferred: o.deferred, from_site: o.deferred, imported: true, ms_order_id: x.id,
      paid_at: o.settled || !o.deferred ? at : null, settled_at: o.settled && isShipped ? new Date() : null,
      history: [{ at: new Date().toISOString(), who: "МойСклад", text: `Загружен из МоегоСклада: заказ ${x.name} от ${at.toLocaleDateString("ru-RU")} (${what})${o.settled && isShipped ? ", уже рассчитан" : ""}` }] as never,
    })
    await svc.createWholesaleOrderItems(items.map((i) => ({ ...i, order_id: order.id })))
    created++
  }
  return { found: orders.length, already: orders.length - todo.length, created, updated, empty: skippedEmpty, with_returns: withReturns, preorders, channel: channel.name }
}
