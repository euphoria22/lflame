import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { MOYSKLAD_MODULE } from "../../modules/moysklad"
import MoyskladModuleService from "../../modules/moysklad/service"
import { ordersExportEnabled } from "../moysklad/export-order"
import { MsStore } from "../moysklad/types"
import { runMoyskladSync } from "../moysklad/run"
import { loadWholesaleBase, resetWholesaleCatalog } from "./catalog"
import { PartnerRow, ws } from "./core"
import type { OrderItemRow, OrderRow } from "./orders"

/**
 * Оптовая заявка ↔ «Заказ покупателя» в МойСклад.
 * Сайт → МС: при одобрении создаётся заказ с резервом; после правок в админке позиции заменяются целиком; отмена снимает резерв.
 * МС → сайт: если заказ правили в МС (позиции, количество, цены), сайт забирает изменения (вебхук или проверка раз в 5 минут).
 * Чтобы не гонять правки по кругу, запоминаем время последнего изменения заказа в МС (ms_updated).
 * Пока выгрузка заказов в МС выключена (MOYSKLAD_ORDERS_ENABLED), заявки работают только на сайте.
 */
const API = "https://api.moysklad.ru/api/remap/1.2"
const meta = (type: string, id: string) => ({ meta: { href: `${API}/entity/${type}/${id}`, type, mediaType: "application/json" } })
const idOf = (href?: string) => href?.split("?")[0].split("/").pop() ?? ""
const typeOf = (href?: string) => href?.split("?")[0].split("/").slice(-2, -1)[0] ?? ""
type MsRow = { id: string; meta: { href: string }; name: string; updated?: string }
type MsPosition = { quantity: number; price: number; reserve?: number; assortment: { meta: { href: string; type?: string }; name?: string; code?: string; article?: string } }

const PAY = { cash: "физлицо (без наценки)", transfer: "юрлицо, перевод на счёт" }

function byName<T extends { name: string }>(rows: T[], name: string): T | undefined {
  const n = (x: string) => x.toLowerCase().replace(/\s+/g, "")
  return rows.find((r) => r.name === name) ?? rows.find((r) => n(r.name).includes(n(name)))
}

function description(o: OrderRow, p: PartnerRow, missing: OrderItemRow[], items: OrderItemRow[] = []) {
  if (o.kind === "dropship") {
    const r = (o.recipient ?? {}) as { name?: string; phone?: string; email?: string | null; city?: string; delivery?: string; pvz_code?: string | null; pvz_address?: string | null; address?: string | null }
    return [
      o.fake ? "ФЕЙК: ПОДДЕЛЬНЫЙ ЧЕК" : null,
      o.status === "canceled" ? "ЗАКАЗ ОТМЕНЁН" : null,
      `Дропшиппинг с сайта № ${o.number}${o.partner_ref ? ` (у партнёра № ${o.partner_ref})` : ""}`,
      `Партнёр: ${p.company}${p.inn ? `, ИНН ${p.inn}` : ""}; ${p.contact_name}, ${p.phone}`,
      `${o.from_site ? "Заказ с сайта. " : ""}Оплата: ${o.deferred ? `отсрочка ${p.drop_days} дн.` : "предоплата"}${o.paid_at ? ", оплачено" : ""}`,
      r.name || r.phone ? `Получатель: ${[r.name, r.phone, r.email].filter(Boolean).join(", ")}` : null,
      o.shipping === "cdek"
        ? `Доставка: СДЭК от магазина, ${r.city ?? ""}, ${r.delivery === "door" ? `адрес: ${r.address ?? ""}` : `ПВЗ ${r.pvz_code ?? ""} ${r.pvz_address ?? ""}`}; стоимость ${o.delivery_cost} ₽ — выставить партнёру`
        : o.carrier ? `Доставка: ${o.carrier} от магазина; стоимость ${o.delivery_cost} ₽ — выставить партнёру` : "Доставка: накладная партнёра (файл в админке сайта)",
      "Без чека и фирменной упаковки LAFLAMME",
      o.comment ? `Комментарий партнёра: ${o.comment}` : null,
      returns(o, items),
      ...missing.map((i) => `НЕТ В МС: ${i.title} ${i.size ?? ""} × ${i.qty} по ${i.price} ₽`),
    ].filter(Boolean).join("\n")
  }
  return [
    o.status === "canceled" ? "ЗАЯВКА ОТМЕНЕНА" : null,
    `Оптовая заявка с сайта № ${o.number}`,
    `Партнёр: ${p.company}${p.inn ? `, ИНН ${p.inn}` : ""}; ${p.contact_name}, ${p.phone}, ${p.email}; ${p.city}`,
    `Оплата: ${PAY[o.payment]}`,
    o.comment ? `Комментарий партнёра: ${o.comment}` : null,
    returns(o, items),
    ...missing.map((i) => `НЕТ В МС: ${i.title} ${i.size ?? ""} × ${i.qty} по ${i.price} ₽`),
  ].filter(Boolean).join("\n")
}

/** Строка о возвратах для комментария заказа в МС */
function returns(o: OrderRow, items: OrderItemRow[]) {
  const back = items.filter((i) => i.returned_qty > 0)
  if (!back.length) return null
  return `ВОЗВРАТ на ${o.returned_total} ₽: ${back.map((i) => `${i.title} ${i.size ?? ""} × ${i.returned_qty}`).join("; ")}${o.refunded_at ? " — деньги партнёру вернули" : ""}`
}

async function counterparty(ms: MoyskladModuleService, container: MedusaContainer, p: PartnerRow): Promise<string> {
  if (p.ms_counterparty_id) return p.ms_counterparty_id
  let id: string | undefined
  if (p.inn) id = (await ms.api.get<{ rows: MsRow[] }>("entity/counterparty", { filter: `inn=${p.inn}` })).rows[0]?.id
  if (!id) id = (await ms.api.get<{ rows: MsRow[] }>("entity/counterparty", { filter: `email=${p.email}` })).rows[0]?.id
  if (!id) {
    const inn = (p.inn ?? "").replace(/\D/g, "")
    const created = await ms.api.post<MsRow>("entity/counterparty", {
      name: p.company,
      companyType: inn.length === 10 ? "legal" : inn.length === 12 ? "entrepreneur" : "individual",
      ...(inn ? { inn } : {}),
      phone: p.phone, email: p.email,
      description: `Оптовый партнёр с сайта. ${p.contact_name}, ${p.city}`,
    })
    id = created.id
  }
  await ws(container).updateWholesalePartners({ id: p.id, ms_counterparty_id: id })
  return id
}

let syncTimer: NodeJS.Timeout | null = null
/** Сверка остатков через 20 секунд после выгрузки (пачка заказов — одна сверка); если сверка уже идёт — пропустится */
function stockSyncSoon(container: MedusaContainer) {
  const ms: MoyskladModuleService = container.resolve(MOYSKLAD_MODULE)
  if (!ms.options.scheduleEnabled || syncTimer) return
  syncTimer = setTimeout(() => {
    syncTimer = null
    runMoyskladSync(container, "stock", "webhook").then(() => resetWholesaleCatalog()).catch(() => null)
  }, 20_000)
}

export async function pushOrderToMs(container: MedusaContainer, orderId: string): Promise<void> {
  const svc = ws(container)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const [order] = (await svc.listWholesaleOrders({ id: orderId })) as unknown as OrderRow[]
  if (!order) return
  // Старый заказ, загруженный из МС: там он настоящий (цены — розница покупателя), сайт его не меняет
  if (order.imported) return
  if (!ordersExportEnabled()) {
    await svc.updateWholesaleOrders({ id: orderId, ms_error: "Выгрузка заказов в МойСклад выключена на сервере" })
    return
  }
  // Новую заявку в МС не отправляем: резерв — только после одобрения
  if (!order.ms_order_id && (order.status === "new" || order.status === "canceled")) return
  const ms: MoyskladModuleService = container.resolve(MOYSKLAD_MODULE)
  try {
    const [partner] = (await svc.listWholesalePartners({ id: order.partner_id })) as unknown as PartnerRow[]
    const items = (await svc.listWholesaleOrderItems({ order_id: orderId }, { take: 2000 })) as unknown as OrderItemRow[]
    const reserve = !["canceled", "shipped"].includes(order.status)
    const linked = items.filter((i) => i.ms_assortment)
    const positions = linked.map((i) => {
      const [type, id] = i.ms_assortment!.split(":")
      return { quantity: i.qty, price: Math.round(i.price * 100), discount: 0, reserve: reserve ? i.qty : 0, assortment: meta(type, id) }
    })
    const desc = description(order, partner, items.filter((i) => !i.ms_assortment), items)
    // Канал продаж «Опт» (MOYSKLAD_WHOLESALE_CHANNEL): ставим и при создании, и при каждом обновлении
    // Дроп-заказы — канал партнёра (например «Neylonov»), если задан в его карточке; иначе по названию партнёра
    const channelName = order.kind === "dropship" ? (partner.ms_channel?.trim() || partner.company) : (process.env.MOYSKLAD_WHOLESALE_CHANNEL || "Опт")
    const channel = byName(await ms.api.listAll<MsRow>("entity/saleschannel").catch(() => []), channelName)
    if (!channel) logger.warn(`Опт: канал продаж «${channelName}» не найден в МойСклад — заявка № ${order.number} без канала`)
    const salesChannel = channel ? { salesChannel: { meta: channel.meta } } : {}
    let saved: MsRow
    if (order.ms_order_id) {
      saved = await ms.api.put<MsRow>(`entity/customerorder/${order.ms_order_id}`, { description: desc, positions, ...salesChannel })
    } else {
      const [organization] = (await ms.api.get<{ rows: MsRow[] }>("entity/organization")).rows
      const stores = await ms.api.listAll<MsStore>("entity/store")
      const store = byName(stores, process.env.MOYSKLAD_ORDER_STORE || "Партизанская") ?? stores.find((x) => x.name === ms.options.storeName)
      const agent = await counterparty(ms, container, partner)
      saved = await ms.api.post<MsRow>("entity/customerorder", {
        organization: { meta: organization.meta },
        agent: meta("counterparty", agent),
        ...(store ? { store: { meta: store.meta } } : {}),
        ...salesChannel,
        externalCode: `${order.kind === "dropship" ? "dropship" : "wholesale"}-${order.id}`,
        description: desc,
        positions,
      })
    }
    await svc.updateWholesaleOrders({ id: orderId, ms_order_id: saved.id, ms_updated: saved.updated ?? null, ms_reserved_at: new Date(), ms_error: channel ? null : `Заказ в МС создан, но канала продаж «${channelName}» там нет — создайте его в МойСклад (Справочники → Каналы продаж) и нажмите «Отправить в МС»` })
    // Резерв в МС изменился — сверяем остатки сайта сразу, не дожидаясь планового запуска раз в 10 минут
    stockSyncSoon(container)
  } catch (e) {
    const msg = (e as Error).message.slice(0, 500)
    logger.error(`Опт: заявка № ${order.number} не ушла в МойСклад: ${msg}`)
    await svc.updateWholesaleOrders({ id: orderId, ms_error: msg })
  }
}

/** Забрать правки заказа из МС. Возвращает true, если на сайте что-то поменялось */
export async function pullOrderFromMs(container: MedusaContainer, orderId: string): Promise<boolean> {
  const svc = ws(container)
  const [order] = (await svc.listWholesaleOrders({ id: orderId })) as unknown as OrderRow[]
  if (!order?.ms_order_id || order.imported || !ordersExportEnabled()) return false
  const ms: MoyskladModuleService = container.resolve(MOYSKLAD_MODULE)
  const head = await ms.api.get<MsRow>(`entity/customerorder/${order.ms_order_id}`)
  if (head.updated && head.updated === order.ms_updated) return false
  const positions = await ms.api.listAll<MsPosition>(`entity/customerorder/${order.ms_order_id}/positions`, { expand: "assortment" })
  const items = (await svc.listWholesaleOrderItems({ order_id: orderId }, { take: 2000 })) as unknown as OrderItemRow[]
  const byKey = new Map(items.filter((i) => i.ms_assortment).map((i) => [i.ms_assortment!, i]))
  const base = await loadWholesaleBase(container)
  const byMs = new Map<string, { p: (typeof base)[number]; v: (typeof base)[number]["variants"][number] }>(base.flatMap((p) => p.variants.filter((v) => v.ms_id).map((v) => [`${v.ms_type}:${v.ms_id}`, { p, v }] as [string, { p: typeof p; v: typeof v }])))

  const changes: string[] = []
  const seen = new Set<string>()
  for (const pos of positions) {
    const href = pos.assortment.meta.href
    const key = `${typeOf(href)}:${idOf(href)}`
    seen.add(key)
    const qty = Math.round(pos.quantity)
    const price = Math.round(pos.price) / 100
    const it = byKey.get(key)
    if (it) {
      if (it.qty !== qty || it.price !== price) {
        await svc.updateWholesaleOrderItems({ id: it.id, qty, price })
        changes.push(`${it.title} ${it.size ?? ""}: ${it.qty !== qty ? `${it.qty} → ${qty} шт.` : ""}${it.price !== price ? ` цена ${it.price} → ${price} ₽` : ""}`.trim())
      }
    } else {
      const hit = byMs.get(key)
      await svc.createWholesaleOrderItems({
        order_id: orderId, variant_id: hit?.v.id ?? null, product_id: hit?.p.id ?? null, handle: hit?.p.handle ?? null,
        title: hit?.p.title ?? pos.assortment.name ?? "Позиция из МойСклад", brand: hit?.p.brand?.name ?? null,
        size: hit?.v.size ?? null, sku: hit?.v.sku ?? pos.assortment.article ?? null, image: hit?.p.images[0] ?? null,
        qty, price, retail_price: hit?.v.retail ?? null, ms_assortment: key,
      })
      changes.push(`Добавлено: ${hit?.p.title ?? pos.assortment.name ?? "позиция"} ${hit?.v.size ?? ""} × ${qty}`.trim())
    }
  }
  const gone = items.filter((i) => i.ms_assortment && !seen.has(i.ms_assortment))
  if (gone.length) {
    await svc.deleteWholesaleOrderItems(gone.map((i) => i.id))
    for (const i of gone) changes.push(`Убрано: ${i.title} ${i.size ?? ""}`.trim())
  }
  const all = (await svc.listWholesaleOrderItems({ order_id: orderId }, { take: 2000 })) as unknown as OrderItemRow[]
  await svc.updateWholesaleOrders({
    id: orderId, ms_updated: head.updated ?? null,
    total: Math.round(all.reduce((a, i) => a + i.qty * i.price, 0) * 100) / 100, units: all.reduce((a, i) => a + i.qty, 0),
    ...(changes.length ? { history: [...(order.history ?? []), { at: new Date().toISOString(), who: "МойСклад", text: changes.join("; ") }].slice(-200) as never } : {}),
  })
  return changes.length > 0
}

/** Проверка всех заявок в работе (на случай, если вебхук не дошёл) */
export async function pullActiveOrders(container: MedusaContainer): Promise<number> {
  if (!ordersExportEnabled()) return 0
  const rows = await ws(container).listWholesaleOrders({ status: ["approved", "confirmed", "paid"] }, { take: 500 })
  let n = 0
  for (const o of rows) {
    if (!o.ms_order_id) continue
    try { if (await pullOrderFromMs(container, o.id)) n++ } catch (e) {
      container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Опт: не удалось прочитать заказ из МС (№ ${o.number}): ${(e as Error).message}`)
    }
  }
  return n
}

/** Вебхук МС на изменение заказа покупателя: id заказа в МС → наша заявка */
export async function pullByMsId(container: MedusaContainer, msOrderId: string): Promise<void> {
  const [o] = await ws(container).listWholesaleOrders({ ms_order_id: msOrderId })
  if (o) await pullOrderFromMs(container, o.id)
}
