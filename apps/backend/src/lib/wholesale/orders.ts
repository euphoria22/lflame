import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { esc, sendTelegram } from "../notify/telegram"
import { forPartner, loadWholesaleBase, resetWholesaleCatalog } from "./catalog"
import { getConfig, hiddenFor, isHidden, PartnerRow, rulesFor, ws } from "./core"
import { Payment, priceFor, Scope } from "./pricing"
import { pushOrderToMs } from "./moysklad"
import { freeStockNow, withStockLock } from "./stock-hold"
import { addDeposit, depositItem, orderMoney, salePlanK } from "./settlement"
import { assertBrandTerms } from "./terms"

/**
 * Оптовые заявки: партнёр собирает корзину → заявка (Telegram + админка) → одобрение и резерв в МойСклад →
 * финальная правка → оплата → отгрузка. Править можно в админке и в МС: изменения расходятся в обе стороны.
 */
export type OrderStatus = "new" | "approved" | "confirmed" | "paid" | "shipped" | "canceled"
export const STATUS_LABEL: Record<OrderStatus, string> = {
  new: "Новая", approved: "Одобрена, резерв", confirmed: "Согласована", paid: "Оплачена", shipped: "Отгружена", canceled: "Отменена",
}
export const PAYMENT_LABEL: Record<Payment, string> = { cash: "Физлицо", transfer: "Юрлицо, перевод" }
/** Состав можно менять до оплаты */
export const EDITABLE: OrderStatus[] = ["new", "approved", "confirmed"]

export type ItemInput = { variant_id: string; qty: number }
export type OrderItemRow = {
  id: string; order_id: string; variant_id: string | null; product_id: string | null; handle: string | null; title: string
  brand: string | null; size: string | null; sku: string | null; image: string | null; qty: number; price: number
  retail_price: number | null; ms_assortment: string | null; returned_qty: number
  /** Распродажа в депозит: товар идёт в депозит (ТЗ, п. 9.10) */
  deposit?: boolean
}
export type OrderRow = {
  id: string; number: number; partner_id: string; status: OrderStatus; payment: Payment; comment: string | null
  manager_note: string | null; total: number; units: number; ms_order_id: string | null; ms_updated: string | null
  ms_error: string | null; history: { at: string; who: string; text: string }[] | null; created_at: Date; updated_at: Date
  kind: "wholesale" | "dropship"; recipient: Record<string, unknown> | null; shipping: "own" | "cdek" | null; partner_ref: string | null
  delivery_cost: number; carrier?: string | null; track_number: string | null; cdek_uuid: string | null; paid_at: Date | null; due_at: Date | null
  returned_total: number; refunded_at: Date | null; deferred: boolean; from_site: boolean
  shipped_at: Date | null; settled_at: Date | null; sale_pct: number | null; deposit_k: number | null; imported: boolean; no_commission: boolean; fake?: boolean
  custom_pct?: number | null; custom_mode?: "commission" | "discount" | null; custom_deposit?: boolean; sale_own?: boolean
}
/** Шаги дроп-заказа для партнёра */
export const DROP_STATUS_LABEL: Record<OrderStatus, string> = {
  new: "Новый", approved: "Принят, резерв", confirmed: "Принят, резерв", paid: "Оплачен", shipped: "Отправлен", canceled: "Отменён",
}

const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`
const adminUrl = (id: string) => `${(process.env.MEDUSA_BACKEND_URL || "http://localhost:9000").replace(/\/+$/, "")}/app/wholesale?order=${id}`

/** Подробное сообщение о заказе в Telegram: партнёр, условия, состав с ценами, суммы, получатель */
export function orderMessage(
  o: Pick<OrderRow, "number" | "kind" | "payment" | "comment" | "recipient" | "shipping" | "carrier" | "partner_ref" | "delivery_cost" | "deferred" | "from_site" | "sale_pct" | "deposit_k" | "no_commission"> & Partial<Pick<OrderRow, "sale_own">> & { id: string },
  items: { title: string; brand: string | null; size: string | null; qty: number; price: number; retail_price: number | null; returned_qty?: number; deposit?: boolean }[],
  p: PartnerRow, extra: (string | null)[] = [],
) {
  const drop = o.kind === "dropship"
  const goods = Math.round(items.reduce((a, i) => a + i.qty * i.price, 0) * 100) / 100
  const units = items.reduce((a, i) => a + i.qty, 0)
  const list = items.slice(0, 30).map((i) =>
    `• ${i.brand ? `${esc(i.brand)} ` : ""}${esc(i.title)}${i.size ? `, ${esc(i.size)}` : ""} × ${i.qty} — ${rub(i.price)}${i.qty > 1 ? ` (${rub(i.qty * i.price)})` : ""}${i.retail_price && i.retail_price > i.price ? ` · ${o.sale_own ? "продажа" : "розница"} ${rub(i.retail_price)}` : ""}${i.deposit ? " · распродажа" : ""}`)
  if (items.length > 30) list.push(`… и ещё ${items.length - 30} поз.`)
  const r = (o.recipient ?? {}) as { name?: string; phone?: string; city?: string; delivery?: string; pvz_address?: string | null; pvz_code?: string | null; address?: string | null }
  const terms = drop ? (o.deferred ? `отсрочка ${p.drop_days} дн.` : "предоплата") : PAYMENT_LABEL[o.payment]
  return [
    `<b>${drop ? "Дроп-заказ" : "Оптовая заявка"} № ${o.number}</b>${o.partner_ref ? ` · у партнёра № ${esc(o.partner_ref)}` : ""}`,
    `${esc(p.company)}${p.inn ? `, ИНН ${esc(p.inn)}` : ""} · ${esc(p.contact_name)}, ${esc(p.phone)}${!drop && p.city ? ` · ${esc(p.city)}` : ""}`,
    drop && o.from_site ? `Заказ с сайта · ${terms}` : terms.charAt(0).toUpperCase() + terms.slice(1),
    "",
    ...list,
    "",
    drop ? null : `Итого: ${units} шт. на ${rub(goods)}`,
    ...(drop ? dropMoneyLines(o, items) : []),
    drop && (r.name || r.phone) ? `Получатель: ${[r.name, r.phone].filter(Boolean).map(esc).join(", ")}` : null,
    drop ? (o.shipping === "cdek"
      ? `СДЭК от магазина: ${esc(r.city ?? "")}, ${r.delivery === "door" ? esc(r.address ?? "") : `ПВЗ ${esc(r.pvz_address ?? r.pvz_code ?? "")}`}`
      : o.carrier ? `Отправляем: ${esc(o.carrier)}, доставка ${rub(o.delivery_cost)}` : "Отправка по накладной партнёра") : null,
    o.comment ? `Комментарий: ${esc(o.comment.slice(0, 500))}` : null,
    ...extra,
    `<a href="${adminUrl(o.id)}">Открыть в админке</a>`,
  ].filter((x) => x !== null).join("\n")
}

/** Деньги дроп-заказа для сообщения: кто сколько платит */
function dropMoneyLines(o: Pick<OrderRow, "deferred" | "delivery_cost" | "sale_pct" | "deposit_k" | "no_commission" | "custom_pct" | "custom_mode" | "custom_deposit"> & Partial<Pick<OrderRow, "sale_own">>, items: { qty: number; price: number; retail_price: number | null; returned_qty?: number; deposit?: boolean }[]) {
  const m = orderMoney(o, items.map((i) => ({ ...i, returned_qty: i.returned_qty ?? 0 })))
  if (m.sale_own) {
    return [
      `Распродажа в депозит: ${o.deferred ? "партнёр должен во взаимозачёт" : "покупатель платит нам"} ${rub(m.due)}${m.delivery ? ` (в т. ч. доставка ${rub(m.delivery)})` : ""}`,
      [m.commission > 0 ? `заработок партнёра ${rub(m.commission)} — во взаимозачёт` : "заработка нет",
        m.deposit > 0 ? `депозит +${rub(m.deposit)} (${rub(m.deposit_base ?? 0)} × ${o.deposit_k ?? 0}) после отправки` : "депозита нет"].join(" · "),
    ]
  }
  if (m.sale_pct !== null) {
    return [
      `Распродажа −${m.sale_pct}%: ${o.deferred ? "партнёр должен во взаимозачёт" : "покупатель платит нам"} ${rub(m.due)}${m.delivery ? ` (в т. ч. доставка ${rub(m.delivery)})` : ""}`,
      `Комиссии нет · депозит партнёра +${rub(m.deposit)} (× ${o.deposit_k ?? 2}) после отправки`,
    ]
  }
  if (o.custom_pct !== null && o.custom_pct !== undefined) {
    const how = o.custom_mode === "discount" ? `скидка ${o.custom_pct}% от нашей розницы` : `комиссия ${o.custom_pct}% от цены продажи`
    return [
      `Своя цена партнёра (${how}): ${o.deferred ? "партнёр должен во взаимозачёт" : "покупатель платит нам"} ${rub(m.due)}${m.delivery ? ` (в т. ч. доставка ${rub(m.delivery)})` : ""}`,
      o.custom_deposit ? `Заработок партнёра ${rub(m.deposit)} — на депозит после отправки` : `Заработок партнёра: ${rub(m.commission)} (во взаимозачёт)`,
    ]
  }
  if (o.no_commission) {
    return [`Без комиссии: ${o.deferred ? "партнёр должен во взаимозачёт" : "покупатель платит нам"} полную цену ${rub(m.due)}${m.delivery ? ` (в т. ч. доставка ${rub(m.delivery)})` : ""}`]
  }
  return o.deferred
    ? [`Партнёр должен во взаимозачёт: ${rub(m.due)}${m.delivery ? ` (его цена ${rub(m.drop)} + доставка ${rub(m.delivery)})` : " (его цена)"}`]
    : [`Покупатель платит нам: ${rub(m.due)}${m.delivery ? ` (розница ${rub(m.retail)} + доставка ${rub(m.delivery)})` : " (розница)"}`, `Комиссия партнёру: ${rub(m.commission)} (во взаимозачёт)`]
}

export async function orderWithItems(container: MedusaContainer, id: string): Promise<{ order: OrderRow; items: OrderItemRow[] } | null> {
  const [order] = await ws(container).listWholesaleOrders({ id })
  if (!order) return null
  const items = (await ws(container).listWholesaleOrderItems({ order_id: id }, { take: 2000 })) as unknown as OrderItemRow[]
  items.sort((a, b) => `${a.brand} ${a.title} ${a.size}`.localeCompare(`${b.brand} ${b.title} ${b.size}`))
  return { order: order as unknown as OrderRow, items }
}

/** Позиции из каталога: цена по способу оплаты (у дропа — цена дропшиппинга), проверка остатка (кроме предзаказа) */
export async function buildItems(container: MedusaContainer, partnerId: string, payment: Payment, input: ItemInput[], checkStock: boolean, scope: Scope = "wholesale") {
  const [base, rules, cfg, hidden] = await Promise.all([loadWholesaleBase(container, { fresh: true }), rulesFor(container, partnerId), getConfig(container), hiddenFor(container, partnerId)])
  const byVariant = new Map(base.flatMap((p) => p.variants.map((v) => [v.id, { p, v }] as const)))
  const merged = new Map<string, number>()
  for (const i of input) {
    const qty = Math.floor(Number(i.qty))
    if (!i?.variant_id || !(qty > 0)) continue
    merged.set(i.variant_id, Math.min(999, (merged.get(i.variant_id) ?? 0) + qty))
  }
  // Остаток — не из кэша каталога (до 30 минут), а прямо сейчас и за вычетом заказов партнёров, ещё не учтённых сверкой с МС
  const free = checkStock ? await freeStockNow(container, [...merged.keys()].filter((id) => byVariant.has(id))) : null
  const items: Omit<OrderItemRow, "id" | "order_id" | "returned_qty">[] = []
  // Цена на сайте сейчас (для распродажи со своей ценой)
  const sites = new Map<string, number>()
  for (const [variantId, qty] of merged) {
    const hit = byVariant.get(variantId)
    if (!hit) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Часть товаров больше не продаётся — обновите страницу")
    const { p, v } = hit
    // Скрытое от партнёра в кабинете не заказать; менеджер в админке (checkStock = false) добавить может
    if (checkStock && isHidden(p, hidden)) throw new MedusaError(MedusaError.Types.INVALID_DATA, `${p.title} больше недоступен для заказа — обновите страницу`)
    // Только то, что есть на остатке в МойСклад (предзаказ без остатка тоже нельзя)
    const left = free?.get(v.id) ?? v.stock
    if (checkStock && left < qty) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, left > 0 ? `${p.title}, ${v.size}: в наличии ${left} шт.` : `${p.title}, ${v.size}: уже нет в наличии — обновите страницу`)
    }
    const priced = forPartner(p, partnerId, rules, cfg, false, scope === "dropship").sizes.find((s) => s.variant_id === v.id)!
    // Цена требует уточнения — партнёр заказать не может (менеджер в админке добавить может)
    if (checkStock && (scope === "dropship" ? priced.drop_ask : priced.ask)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `${p.title}: цена требует уточнения — напишите менеджеру`)
    }
    items.push({
      variant_id: v.id, product_id: p.id, handle: p.handle, title: p.title, brand: p.brand?.name ?? null, size: v.size, sku: v.sku,
      image: p.images[0] ?? null, qty, price: scope === "dropship" ? priced.drop! : priceFor(priced, payment), retail_price: v.retail,
      ms_assortment: v.ms_id ? `${v.ms_type}:${v.ms_id}` : null,
    })
    sites.set(v.id, v.site || v.retail)
  }
  return { items, cfg, sites }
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
  // Проверка остатка и запись заказа — по очереди с другими заказами (иначе два заказа «видят» одну последнюю штуку)
  const { order, items } = await withStockLock(container, async () => {
    const { items, cfg } = await buildItems(container, partner.id, payment, body.items ?? [], true)
    if (!items.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Корзина пуста")
    const t = totals(items)
    if (cfg.min_order > 0 && t.total < cfg.min_order) throw new MedusaError(MedusaError.Types.INVALID_DATA, `Минимальная сумма заявки — ${rub(cfg.min_order)}`)
    // Условия по брендам (шаблон партнёра или общий): минимум на бренд или другие бренды на % от его суммы
    await assertBrandTerms(container, partner, items)

    const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const next = Number((await pg.raw(`select coalesce(max(number), 1000) + 1 as n from wholesale_order`)).rows[0].n)
    const order = await ws(container).createWholesaleOrders({
      number: next, partner_id: partner.id, status: "new", payment, comment: body.comment?.trim().slice(0, 2000) || null,
      total: t.total, units: t.units, history: [{ at: new Date().toISOString(), who: partner.company, text: "Заявка отправлена" }] as never,
    })
    await ws(container).createWholesaleOrderItems(items.map((i) => ({ ...i, order_id: order.id })))
    return { order, items }
  })
  // Каталог партнёров покажет остаток уже за вычетом этого заказа
  resetWholesaleCatalog()
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  await sendTelegram(orderMessage(order as unknown as OrderRow, items, partner), logger)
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
      if (!order.deferred && !order.paid_at && !extra.paid_at) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Заказ по предоплате — сначала отметьте оплату")
      if (!order.paid_at) extra.due_at = new Date(Date.now() + (partner?.drop_days ?? 7) * 86_400_000)
    }
  }
  if (status === "shipped" && !order.shipped_at) extra.shipped_at = new Date()
  // Распродажа отправлена — депозит партнёра пополняется (сумма × множитель)
  if (status === "shipped" && order.kind === "dropship" && (order.sale_pct !== null || order.sale_own || order.custom_deposit)) {
    // План распродажи за месяц выполнен — множитель выше (и доначисление прошлым заказам месяца)
    if ((order.sale_pct !== null || order.sale_own) && order.deposit_k) {
      const [p] = (await ws(container).listWholesalePartners({ id: order.partner_id })) as unknown as PartnerRow[]
      const om = orderMoney(order, cur.items)
      const k = p ? await salePlanK(container, p, order, om.sale_retail ?? om.retail, who) : order.deposit_k
      if (k !== order.deposit_k) { order.deposit_k = k; extra.deposit_k = k }
    }
    const m = orderMoney(order, cur.items)
    const what = order.sale_pct !== null ? `Распродажа −${order.sale_pct}%: ${rub(m.drop)} × ${order.deposit_k ?? 2}` : order.sale_own ? `Распродажа в депозит: ${rub(m.deposit_base ?? m.drop)} × ${order.deposit_k ?? 0}` : `Своя цена: заработок партнёра с заказа`
    if (m.deposit > 0) await addDeposit(container, order.partner_id, { amount: m.deposit, kind: "sale", order_id: id, note: what, who })
  }
  await ws(container).updateWholesaleOrders({ id, status, ...extra, history: note(order, who, `Статус: ${(order.kind === "dropship" ? DROP_STATUS_LABEL : STATUS_LABEL)[status]}`) })
  if (status === "approved" || status === "canceled" || order.ms_order_id) await pushOrderToMs(container, id)
  resetWholesaleCatalog()
  return orderWithItems(container, id)
}

/**
 * Фейк: партнёр прислал поддельный чек. Отметка оплаты снимается; если заказ ещё не отправлен — он отменяется
 * (резерв в МС снимается), если уже отправлен — остаётся долг партнёра. Отметку можно снять, если ошиблись.
 */
export async function setFake(container: MedusaContainer, id: string, fake: boolean, who: string) {
  const cur = await orderWithItems(container, id)
  if (!cur) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Заказ не найден")
  const { order } = cur
  if (Boolean(order.fake) === fake) return cur
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  if (!fake) {
    await ws(container).updateWholesaleOrders({ id, fake: false, history: note(order, who, "Отметка «Фейк» снята") })
    if (order.ms_order_id) await pushOrderToMs(container, id)
    return orderWithItems(container, id)
  }
  const shipped = order.status === "shipped"
  await ws(container).updateWholesaleOrders({ id, fake: true, paid_at: null, history: note(order, who, `Фейк: поддельный чек${shipped ? " — оплата снята, заказ уже отправлен" : ""}`) })
  if (!shipped && order.status !== "canceled") await setStatus(container, id, "canceled", who)
  else if (order.ms_order_id) await pushOrderToMs(container, id)
  const [partner] = (await ws(container).listWholesalePartners({ id: order.partner_id })) as unknown as PartnerRow[]
  await sendTelegram([
    `🚫 <b>Фейк: поддельный чек</b> — ${order.kind === "dropship" ? "дроп-заказ" : "заявка"} № ${order.number}`,
    `Партнёр: ${esc(partner?.company ?? "—")}`,
    shipped ? "Заказ уже отправлен — оплата снята, партнёр должен" : "Заказ отменён, резерв снят",
  ].join("\n"), logger)
  return orderWithItems(container, id)
}

/** Дроп: оплата получена (при отсрочке — после отправки) или отметка снята */
export async function setPaid(container: MedusaContainer, id: string, paid: boolean, who: string) {
  const cur = await orderWithItems(container, id)
  if (!cur || cur.order.kind !== "dropship") throw new MedusaError(MedusaError.Types.NOT_FOUND, "Заказ не найден")
  const { order } = cur
  if (paid && order.fake) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Заказ помечен как фейк — сначала снимите отметку")
  const status = paid && ["new", "approved", "confirmed"].includes(order.status) ? "paid" : !paid && order.status === "paid" ? "approved" : order.status
  await ws(container).updateWholesaleOrders({ id, paid_at: paid ? new Date() : null, status, history: note(order, who, paid ? "Оплата получена" : "Отметка об оплате снята") })
  if (status !== order.status && order.ms_order_id) await pushOrderToMs(container, id)
  return orderWithItems(container, id)
}

/** Дроп: с комиссией партнёру или без — пока заказ не закрыт взаимозачётом */
export async function setNoCommission(container: MedusaContainer, id: string, no: boolean, who: string) {
  const cur = await orderWithItems(container, id)
  if (!cur || cur.order.kind !== "dropship") throw new MedusaError(MedusaError.Types.NOT_FOUND, "Заказ не найден")
  if (cur.order.settled_at) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Заказ уже во взаимозачёте")
  if (cur.order.sale_pct !== null) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "По распродаже комиссии и так нет")
  if (cur.order.custom_pct !== null && cur.order.custom_pct !== undefined) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "У заказа своя цена партнёра — заработок задан процентом")
  await ws(container).updateWholesaleOrders({ id, no_commission: no, history: note(cur.order, who, no ? "Без комиссии партнёру: он должен полную цену" : "С комиссией партнёру") })
  return orderWithItems(container, id)
}

/**
 * Дроп: цена для покупателя и процент партнёра вручную — пока заказ не закрыт взаимозачётом.
 * Цена позиции у покупателя (retail_price) задаётся как есть, цена партнёра = цена покупателя − процент.
 * Дальше заказ считается как «своя цена» с комиссией: заработок партнёра = цена покупателя − его цена.
 */
export async function setDropPricing(container: MedusaContainer, id: string, who: string, input: { pct: number; mode?: "commission" | "discount"; items: { id: string; retail: number; base?: number }[] }) {
  const mode = input.mode === "discount" ? "discount" : "commission"
  const cur = await orderWithItems(container, id)
  if (!cur || cur.order.kind !== "dropship") throw new MedusaError(MedusaError.Types.NOT_FOUND, "Заказ не найден")
  const { order, items } = cur
  if (order.settled_at) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Заказ уже во взаимозачёте")
  if (order.status === "canceled") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Заказ отменён")
  if (order.sale_pct !== null || order.sale_own) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Заказ по распродаже — цену не менять")
  if (order.custom_deposit && order.status === "shipped") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Заработок по заказу уже ушёл на депозит — цену после отправки не менять")
  const pct = Math.round(Number(input.pct) * 10) / 10
  if (!Number.isFinite(pct) || pct < 0 || pct > 90) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Процент партнёра — от 0 до 90")
  const want = new Map((input.items ?? []).map((i) => [i.id, Math.round(Number(i.retail) * 100) / 100]))
  const bases = new Map((input.items ?? []).map((i) => [i.id, Math.round(Number(i.base) * 100) / 100]))
  const changes: string[] = []
  for (const it of items) {
    const retail = want.has(it.id) ? want.get(it.id)! : it.retail_price ?? it.price
    if (!Number.isFinite(retail) || retail <= 0) throw new MedusaError(MedusaError.Types.INVALID_DATA, `${it.title}: укажите цену для покупателя`)
    // Комиссия — процент от цены покупателя; скидка — цена партнёра = наша розница − процент, всё сверху — партнёру
    const base = mode === "discount" ? bases.get(it.id) ?? NaN : retail
    if (!Number.isFinite(base) || base <= 0) throw new MedusaError(MedusaError.Types.INVALID_DATA, `${it.title}: укажите нашу розницу`)
    const price = Math.round(base * (1 - pct / 100) * 100) / 100
    if (price > retail) throw new MedusaError(MedusaError.Types.INVALID_DATA, `${it.title}: цена для покупателя ${rub(retail)} ниже цены партнёра ${rub(price)}`)
    if (retail !== (it.retail_price ?? it.price) || price !== it.price) {
      await ws(container).updateWholesaleOrderItems({ id: it.id, retail_price: retail, price })
      changes.push(`${it.title}${it.size ? ` ${it.size}` : ""}: покупатель ${rub(retail)}, партнёр ${rub(price)}`)
    }
  }
  if (!changes.length && order.custom_pct === pct && order.custom_mode === mode && !order.no_commission) return orderWithItems(container, id)
  const fresh = (await orderWithItems(container, id))!.items
  await ws(container).updateWholesaleOrders({
    id, ...totals(fresh), custom_pct: pct, custom_mode: mode, no_commission: false,
    history: note(order, who, [`Цена и процент партнёра изменены вручную: ${mode === "discount" ? `скидка ${pct}% от нашей розницы` : `комиссия ${pct}%`}`, ...changes].join("; ")),
  })
  if (order.ms_order_id) await pushOrderToMs(container, id)
  return orderWithItems(container, id)
}

/** Наша текущая розница по позициям заказа — для расчёта «скидкой от нашей розницы» */
export async function ourRetail(container: MedusaContainer, id: string): Promise<Record<string, number | null>> {
  const cur = await orderWithItems(container, id)
  if (!cur) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Заказ не найден")
  const base = await loadWholesaleBase(container)
  const byVariant = new Map(base.flatMap((p) => p.variants.map((v) => [v.id, v.retail] as const)))
  return Object.fromEntries(cur.items.map((i) => [i.id, (i.variant_id && byVariant.get(i.variant_id)) || null]))
}

/**
 * Дроп: отправка нашей службой (Почта России или другая) с ценой доставки вручную, или правка цены доставки СДЭК.
 * Доставку платит покупатель/партнёр вместе с заказом; в комиссию и депозит партнёра она не входит.
 * carrier = null — вернуть «накладная партнёра» (у СДЭК-заказа служба не меняется, только цена).
 */
export async function setDropDelivery(container: MedusaContainer, id: string, who: string, input: { carrier?: string | null; cost: number }) {
  const cur = await orderWithItems(container, id)
  if (!cur || cur.order.kind !== "dropship") throw new MedusaError(MedusaError.Types.NOT_FOUND, "Заказ не найден")
  const { order } = cur
  if (order.settled_at) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Заказ уже во взаимозачёте")
  if (order.status === "canceled") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Заказ отменён")
  const cost = Math.round(Number(input.cost) * 100) / 100
  if (!Number.isFinite(cost) || cost < 0 || cost > 100000) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Укажите цену доставки")
  const carrier = order.shipping === "cdek" ? null : input.carrier?.trim().slice(0, 60) || null
  const what = order.shipping === "cdek" ? `Доставка СДЭК: ${rub(cost)}` : carrier ? `Отправка: ${carrier}, доставка ${rub(cost)}` : `Отправка по накладной партнёра${cost ? `, доставка ${rub(cost)}` : ""}`
  await ws(container).updateWholesaleOrders({ id, carrier, delivery_cost: cost, history: note(order, who, what) })
  if (order.ms_order_id) await pushOrderToMs(container, id)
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

/** Оплачен ли заказ: у дропа — отметка оплаты, у опта — статус «оплачена» или «отгружена» */
export const isPaid = (o: OrderRow) => (o.kind === "dropship" ? Boolean(o.paid_at) : o.status === "paid" || o.status === "shipped")

/**
 * Возврат: частичный (выбранные позиции и количество) или полный (всё, что ещё не вернули).
 * Сумма возврата уменьшает долг партнёра; если заказ уже оплачен — партнёру надо вернуть деньги (отметка «Деньги вернули»).
 * В МойСклад возврат дописывается в комментарий заказа; документ «Возврат покупателя» оформляется там, как обычно.
 */
export async function makeReturn(container: MedusaContainer, id: string, who: string, input: { items?: { id: string; qty: number }[]; full?: boolean; reason?: string | null }) {
  const cur = await orderWithItems(container, id)
  if (!cur) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Заказ не найден")
  const { order, items } = cur
  if (!["paid", "shipped"].includes(order.status)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Возврат — для оплаченных или отправленных заказов. До этого состав можно просто изменить")
  const want = new Map((input.items ?? []).map((i) => [i.id, Math.max(0, Math.floor(Number(i.qty)) || 0)]))
  const lines: { it: OrderItemRow; qty: number }[] = []
  for (const it of items) {
    const left = it.qty - (it.returned_qty ?? 0)
    const qty = input.full ? left : Math.min(left, want.get(it.id) ?? 0)
    if (qty > 0) lines.push({ it, qty })
  }
  if (!lines.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Выберите, что возвращают")
  for (const { it, qty } of lines) await ws(container).updateWholesaleOrderItems({ id: it.id, returned_qty: (it.returned_qty ?? 0) + qty })
  const amount = Math.round(lines.reduce((a, l) => a + l.qty * l.it.price, 0) * 100) / 100
  const left = items.reduce((a, it) => a + it.qty - (it.returned_qty ?? 0), 0) - lines.reduce((a, l) => a + l.qty, 0)
  const reason = input.reason?.trim().slice(0, 500) || null
  // Распродажа уже отправлена и пополнила депозит — возврат его уменьшает
  if (order.kind === "dropship" && (order.sale_pct !== null || (order.sale_own && order.deposit_k)) && order.status === "shipped") {
    // Распродажа в депозит: депозит был только с товаров распродажи без заработка
    const base = order.sale_own ? Math.round(lines.filter((l) => depositItem(l.it)).reduce((a, l) => a + l.qty * l.it.price, 0) * 100) / 100 : amount
    if (base > 0) await addDeposit(container, order.partner_id, { amount: -Math.round(base * (order.deposit_k ?? 2) * 100) / 100, kind: "sale", order_id: id, note: `Возврат по распродаже на ${rub(base)}`, who })
  }
  // Своя цена с заработком на депозит — возврат забирает заработок с возвращённых вещей
  if (order.kind === "dropship" && order.sale_pct === null && order.custom_deposit && order.status === "shipped") {
    const earned = Math.round(lines.reduce((a, l) => a + l.qty * Math.max(0, (l.it.retail_price ?? l.it.price) - l.it.price), 0) * 100) / 100
    if (earned > 0) await addDeposit(container, order.partner_id, { amount: -earned, kind: "sale", order_id: id, note: `Возврат по заказу со своей ценой: −${rub(earned)}`, who })
  }
  const text = `${left === 0 ? "Полный возврат" : "Возврат"}: ${lines.map((l) => `${l.it.title}${l.it.size ? ` ${l.it.size}` : ""} × ${l.qty}`).join(", ")} на ${rub(amount)}${reason ? ` (${reason})` : ""}`
  await ws(container).updateWholesaleOrders({
    id, returned_total: Math.round(((order.returned_total ?? 0) + amount) * 100) / 100,
    // Деньги за оплаченный заказ надо вернуть — отметка снимается до «Деньги вернули»
    ...(isPaid(order) ? { refunded_at: null } : {}),
    history: note(order, who, text),
  })
  const [partner] = (await ws(container).listWholesalePartners({ id: order.partner_id })) as unknown as PartnerRow[]
  await sendTelegram([
    `<b>${order.kind === "dropship" ? "Дроп-заказ" : "Оптовая заявка"} № ${order.number}: ${left === 0 ? "полный возврат" : "возврат"}</b>`,
    esc(partner?.company ?? ""),
    esc(text),
    isPaid(order) ? `Партнёру вернуть ${rub(amount)}` : null,
    `<a href="${adminUrl(id)}">Открыть в админке</a>`,
  ].filter(Boolean).join("\n"), container.resolve(ContainerRegistrationKeys.LOGGER))
  if (order.ms_order_id) await pushOrderToMs(container, id)
  return orderWithItems(container, id)
}

/** Деньги за возврат партнёру вернули (или отметку сняли) */
export async function setRefunded(container: MedusaContainer, id: string, done: boolean, who: string) {
  const cur = await orderWithItems(container, id)
  if (!cur) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Заказ не найден")
  if (!cur.order.returned_total) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Возвратов нет")
  await ws(container).updateWholesaleOrders({ id, refunded_at: done ? new Date() : null, history: note(cur.order, who, done ? `Деньги за возврат вернули: ${rub(cur.order.returned_total)}` : "Отметка о возврате денег снята") })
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

/**
 * Удалить заказ (по ошибке, тестовый, дубль). Заказ во взаимозачёте не удаляется.
 * Резерв в МойСклад снимается (заказ там отменяется), депозит, начисленный за заказ, откатывается.
 */
export async function deleteOrder(container: MedusaContainer, id: string, who: string) {
  const cur = await orderWithItems(container, id)
  if (!cur) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Заказ не найден")
  const { order } = cur
  if (order.settled_at) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Заказ уже во взаимозачёте — удалить нельзя, только сделать возврат")
  // Резерв в МС: отменяем заказ там (загруженные из МС не трогаем — сайт их в МС не меняет)
  if (order.ms_order_id && order.status !== "canceled" && !order.imported) await setStatus(container, id, "canceled", who).catch(() => null)
  const svc = ws(container)
  const dep = (await svc.listWholesaleDeposits({ order_id: id }, { take: 1000 })) as unknown as { amount: number }[]
  const sum = Math.round(dep.reduce((a, e) => a + e.amount, 0) * 100) / 100
  if (sum) await addDeposit(container, order.partner_id, { amount: -sum, kind: "adjust", order_id: null, note: `Заказ № ${order.number} удалён`, who })
  const items = await svc.listWholesaleOrderItems({ order_id: id }, { take: 10000, select: ["id"] })
  if (items.length) await svc.deleteWholesaleOrderItems(items.map((i) => i.id))
  const files = await svc.listWholesaleLabels({ order_id: id }, { select: ["id"] })
  if (files.length) await svc.deleteWholesaleLabels(files.map((f) => f.id))
  await svc.deleteWholesaleOrders(id)
  resetWholesaleCatalog()
  await sendTelegram(`🗑 ${order.kind === "dropship" ? "Дроп-заказ" : "Оптовая заявка"} № ${order.number} удалён (${esc(who)})`, container.resolve(ContainerRegistrationKeys.LOGGER))
}
