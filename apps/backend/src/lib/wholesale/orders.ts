import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { esc, sendTelegram } from "../notify/telegram"
import { forPartner, loadWholesaleBase, resetWholesaleCatalog } from "./catalog"
import { getConfig, hiddenFor, isHidden, PartnerRow, rulesFor, ws } from "./core"
import { Payment, priceFor, Scope } from "./pricing"
import { pushOrderToMs } from "./moysklad"

/**
 * Оптовые заявки: партнёр собирает корзину → заявка (Telegram + админка) → одобрение и резерв в МоёмСкладе →
 * финальная правка → оплата → отгрузка. Править можно в админке и в МС: изменения расходятся в обе стороны.
 */
export type OrderStatus = "new" | "approved" | "confirmed" | "paid" | "shipped" | "canceled"
export const STATUS_LABEL: Record<OrderStatus, string> = {
  new: "Новая", approved: "Одобрена, резерв", confirmed: "Согласована", paid: "Оплачена", shipped: "Отгружена", canceled: "Отменена",
}
export const PAYMENT_LABEL: Record<Payment, string> = { cash: "Наличные", transfer: "Перевод на счёт юрлица" }
/** Состав можно менять до оплаты */
export const EDITABLE: OrderStatus[] = ["new", "approved", "confirmed"]

export type ItemInput = { variant_id: string; qty: number }
export type OrderItemRow = {
  id: string; order_id: string; variant_id: string | null; product_id: string | null; handle: string | null; title: string
  brand: string | null; size: string | null; sku: string | null; image: string | null; qty: number; price: number
  retail_price: number | null; ms_assortment: string | null
}
export type OrderRow = {
  id: string; number: number; partner_id: string; status: OrderStatus; payment: Payment; comment: string | null
  manager_note: string | null; total: number; units: number; ms_order_id: string | null; ms_updated: string | null
  ms_error: string | null; history: { at: string; who: string; text: string }[] | null; created_at: Date; updated_at: Date
  kind: "wholesale" | "dropship"; recipient: Record<string, unknown> | null; shipping: "own" | "cdek" | null; partner_ref: string | null
  delivery_cost: number; track_number: string | null; cdek_uuid: string | null; paid_at: Date | null; due_at: Date | null
}
/** Шаги дроп-заказа для партнёра */
export const DROP_STATUS_LABEL: Record<OrderStatus, string> = {
  new: "Новый", approved: "Принят, резерв", confirmed: "Принят, резерв", paid: "Оплачен", shipped: "Отправлен", canceled: "Отменён",
}

const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`
const adminUrl = (id: string) => `${(process.env.MEDUSA_BACKEND_URL || "http://localhost:9000").replace(/\/+$/, "")}/app/wholesale?order=${id}`

export async function orderWithItems(container: MedusaContainer, id: string): Promise<{ order: OrderRow; items: OrderItemRow[] } | null> {
  const [order] = await ws(container).listWholesaleOrders({ id })
  if (!order) return null
  const items = (await ws(container).listWholesaleOrderItems({ order_id: id }, { take: 2000 })) as unknown as OrderItemRow[]
  items.sort((a, b) => `${a.brand} ${a.title} ${a.size}`.localeCompare(`${b.brand} ${b.title} ${b.size}`))
  return { order: order as unknown as OrderRow, items }
}

/** Позиции из каталога: цена по способу оплаты (у дропа — цена дропшиппинга), проверка остатка (кроме предзаказа) */
export async function buildItems(container: MedusaContainer, partnerId: string, payment: Payment, input: ItemInput[], checkStock: boolean, scope: Scope = "wholesale") {
  const [base, rules, cfg, hidden] = await Promise.all([loadWholesaleBase(container), rulesFor(container, partnerId), getConfig(container), hiddenFor(container, partnerId)])
  const byVariant = new Map(base.flatMap((p) => p.variants.map((v) => [v.id, { p, v }] as const)))
  const merged = new Map<string, number>()
  for (const i of input) {
    const qty = Math.floor(Number(i.qty))
    if (!i?.variant_id || !(qty > 0)) continue
    merged.set(i.variant_id, Math.min(999, (merged.get(i.variant_id) ?? 0) + qty))
  }
  const items: Omit<OrderItemRow, "id" | "order_id">[] = []
  for (const [variantId, qty] of merged) {
    const hit = byVariant.get(variantId)
    if (!hit) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Часть товаров больше не продаётся — обновите страницу")
    const { p, v } = hit
    // Скрытое от партнёра в кабинете не заказать; менеджер в админке (checkStock = false) добавить может
    if (checkStock && isHidden(p, hidden)) throw new MedusaError(MedusaError.Types.INVALID_DATA, `${p.title} больше недоступен для заказа — обновите страницу`)
    if (checkStock && !p.preorder && v.stock < qty) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `${p.title}, ${v.size}: в наличии ${v.stock} шт.`)
    }
    const priced = forPartner(p, partnerId, rules, cfg, false, scope === "dropship").sizes.find((s) => s.variant_id === v.id)!
    items.push({
      variant_id: v.id, product_id: p.id, handle: p.handle, title: p.title, brand: p.brand?.name ?? null, size: v.size, sku: v.sku,
      image: p.images[0] ?? null, qty, price: scope === "dropship" ? priced.drop! : priceFor(priced, payment), retail_price: v.retail,
      ms_assortment: v.ms_id ? `${v.ms_type}:${v.ms_id}` : null,
    })
  }
  return { items, cfg }
}

export const totals = (items: { qty: number; price: number }[]) => ({
  total: Math.round(items.reduce((a, i) => a + i.qty * i.price, 0) * 100) / 100,
  units: items.reduce((a, i) => a + i.qty, 0),
})

// История — массив в jsonb (тип поля в модели — объект, поэтому приведение)
export const note = (o: OrderRow, who: string, text: string) => [...(o.history ?? []), { at: new Date().toISOString(), who, text }].slice(-200) as never

export async function createOrder(container: MedusaContainer, partner: PartnerRow, body: { payment: Payment; comment?: string; items: ItemInput[] }) {
  if (partner.status !== "approved") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Доступ к оптовым заказам ещё не открыт")
  const payment: Payment = body.payment === "transfer" ? "transfer" : "cash"
  const { items, cfg } = await buildItems(container, partner.id, payment, body.items ?? [], true)
  if (!items.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Корзина пуста")
  const t = totals(items)
  if (cfg.min_order > 0 && t.total < cfg.min_order) throw new MedusaError(MedusaError.Types.INVALID_DATA, `Минимальная сумма заявки — ${rub(cfg.min_order)}`)

  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const next = Number((await pg.raw(`select coalesce(max(number), 1000) + 1 as n from wholesale_order`)).rows[0].n)
  const order = await ws(container).createWholesaleOrders({
    number: next, partner_id: partner.id, status: "new", payment, comment: body.comment?.trim().slice(0, 2000) || null,
    total: t.total, units: t.units, history: [{ at: new Date().toISOString(), who: partner.company, text: "Заявка отправлена" }] as never,
  })
  await ws(container).createWholesaleOrderItems(items.map((i) => ({ ...i, order_id: order.id })))
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  await sendTelegram([
    `<b>Оптовая заявка № ${next}</b>`,
    `${esc(partner.company)}${partner.city ? `, ${esc(partner.city)}` : ""}`,
    `${t.units} шт. на ${rub(t.total)} · ${PAYMENT_LABEL[payment]}`,
    body.comment ? `Комментарий: ${esc(body.comment.slice(0, 300))}` : null,
    `<a href="${adminUrl(order.id)}">Открыть в админке</a>`,
  ].filter(Boolean).join("\n"), logger)
  return order
}

/**
 * Правка заявки в админке: состав, количество, цены, способ оплаты, заметка.
 * Цена позиции задаётся вручную; новые позиции — по цене партнёра. Если заявка уже в МС — изменения уходят туда.
 */
export async function updateOrder(
  container: MedusaContainer, id: string, who: string,
  patch: { items?: { id?: string; variant_id?: string; qty: number; price?: number }[]; payment?: Payment; manager_note?: string | null; comment?: string | null },
) {
  const cur = await orderWithItems(container, id)
  if (!cur) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Заявка не найдена")
  const { order } = cur
  if (patch.items && !EDITABLE.includes(order.status)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Оплаченную или отменённую заявку менять нельзя")
  const changes: string[] = []

  if (patch.items) {
    const old = new Map(cur.items.map((i) => [i.id, i]))
    const keep = new Set<string>()
    const add: ItemInput[] = []
    for (const r of patch.items) {
      const qty = Math.max(0, Math.floor(Number(r.qty)))
      if (r.id && old.has(r.id)) {
        const it = old.get(r.id)!
        if (!qty) continue
        keep.add(r.id)
        const price = typeof r.price === "number" && r.price >= 0 ? Math.round(r.price * 100) / 100 : it.price
        if (qty !== it.qty || price !== it.price) {
          await ws(container).updateWholesaleOrderItems({ id: it.id, qty, price })
          changes.push(`${it.title} ${it.size ?? ""}: ${it.qty !== qty ? `${it.qty} → ${qty} шт.` : ""}${it.price !== price ? ` цена ${rub(it.price)} → ${rub(price)}` : ""}`.trim())
        }
      } else if (r.variant_id && qty) add.push({ variant_id: r.variant_id, qty })
    }
    const removed = cur.items.filter((i) => !keep.has(i.id))
    if (removed.length) {
      await ws(container).deleteWholesaleOrderItems(removed.map((i) => i.id))
      for (const i of removed) changes.push(`Убрано: ${i.title} ${i.size ?? ""}`.trim())
    }
    if (add.length) {
      const { items } = await buildItems(container, order.partner_id, patch.payment ?? order.payment, add, false, order.kind === "dropship" ? "dropship" : "wholesale")
      await ws(container).createWholesaleOrderItems(items.map((i) => ({ ...i, order_id: id })))
      for (const i of items) changes.push(`Добавлено: ${i.title} ${i.size ?? ""} × ${i.qty}`)
    }
  }
  const upd: Record<string, unknown> = {}
  if (patch.payment && patch.payment !== order.payment) {
    upd.payment = patch.payment
    // Цены позиций — на наценку за перевод вверх или вниз (ручные правки цен сохраняются в той же пропорции)
    const cfg = await getConfig(container)
    const k = 1 + cfg.transfer_pct / 100
    const step = cfg.rounding > 1 ? cfg.rounding : 1
    const cur2 = (await orderWithItems(container, id))!.items
    for (const it of cur2) {
      const raw = patch.payment === "transfer" ? it.price * k : it.price / k
      const price = patch.payment === "transfer" ? Math.ceil(Math.round(raw * 100) / 100 / step) * step : Math.round(raw / step) * step
      if (price !== it.price) await ws(container).updateWholesaleOrderItems({ id: it.id, price })
    }
    changes.push(`Оплата: ${PAYMENT_LABEL[patch.payment]}, цены пересчитаны`)
  }
  if (patch.manager_note !== undefined) upd.manager_note = patch.manager_note?.trim().slice(0, 4000) || null
  if (patch.comment !== undefined) upd.comment = patch.comment?.trim().slice(0, 2000) || null

  const items = (await orderWithItems(container, id))!.items
  Object.assign(upd, totals(items))
  if (changes.length) upd.history = note(order, who, changes.join("; "))
  await ws(container).updateWholesaleOrders({ id, ...upd })
  if (order.ms_order_id && changes.length) await pushOrderToMs(container, id)
  return orderWithItems(container, id)
}

/** Смена статуса. Одобрение создаёт заказ в МС с резервом, отмена снимает резерв */
export async function setStatus(container: MedusaContainer, id: string, status: OrderStatus, who: string) {
  const cur = await orderWithItems(container, id)
  if (!cur) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Заявка не найдена")
  const { order } = cur
  if (order.status === status) return cur
  if (order.status === "canceled") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Заявка отменена")
  const extra: Record<string, unknown> = {}
  if (order.kind === "dropship") {
    const [partner] = (await ws(container).listWholesalePartners({ id: order.partner_id })) as unknown as PartnerRow[]
    if (status === "paid" && !order.paid_at) extra.paid_at = new Date()
    if (status === "shipped") {
      if (partner?.drop_payment !== "deferred" && !order.paid_at && !extra.paid_at) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Партнёр работает по предоплате — сначала отметьте оплату")
      if (!order.paid_at) extra.due_at = new Date(Date.now() + (partner?.drop_days ?? 7) * 86_400_000)
    }
  }
  await ws(container).updateWholesaleOrders({ id, status, ...extra, history: note(order, who, `Статус: ${(order.kind === "dropship" ? DROP_STATUS_LABEL : STATUS_LABEL)[status]}`) })
  if (status === "approved" || status === "canceled" || order.ms_order_id) await pushOrderToMs(container, id)
  resetWholesaleCatalog()
  return orderWithItems(container, id)
}

/** Дроп: оплата получена (при отсрочке — после отправки) или отметка снята */
export async function setPaid(container: MedusaContainer, id: string, paid: boolean, who: string) {
  const cur = await orderWithItems(container, id)
  if (!cur || cur.order.kind !== "dropship") throw new MedusaError(MedusaError.Types.NOT_FOUND, "Заказ не найден")
  const { order } = cur
  const status = paid && ["new", "approved", "confirmed"].includes(order.status) ? "paid" : !paid && order.status === "paid" ? "approved" : order.status
  await ws(container).updateWholesaleOrders({ id, paid_at: paid ? new Date() : null, status, history: note(order, who, paid ? "Оплата получена" : "Отметка об оплате снята") })
  if (status !== order.status && order.ms_order_id) await pushOrderToMs(container, id)
  return orderWithItems(container, id)
}

/** Дроп: номер отслеживания вручную (накладная партнёра или исправление) */
export async function setTrack(container: MedusaContainer, id: string, track: string | null, who: string) {
  const cur = await orderWithItems(container, id)
  if (!cur || cur.order.kind !== "dropship") throw new MedusaError(MedusaError.Types.NOT_FOUND, "Заказ не найден")
  const t = track?.trim().slice(0, 60) || null
  await ws(container).updateWholesaleOrders({ id, track_number: t, history: note(cur.order, who, t ? `Трек-номер: ${t}` : "Трек-номер удалён") })
  return orderWithItems(container, id)
}

/** Партнёр может отменить заявку, пока её не одобрили */
export async function cancelByPartner(container: MedusaContainer, partner: PartnerRow, id: string) {
  const cur = await orderWithItems(container, id)
  if (!cur || cur.order.partner_id !== partner.id) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Заявка не найдена")
  if (cur.order.status !== "new") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Заявку уже взяли в работу — напишите менеджеру")
  await ws(container).updateWholesaleOrders({ id, status: "canceled", history: note(cur.order, partner.company, "Отменена партнёром") })
  await sendTelegram(`Оптовая заявка № ${cur.order.number} отменена партнёром (${esc(partner.company)})`, container.resolve(ContainerRegistrationKeys.LOGGER))
}
