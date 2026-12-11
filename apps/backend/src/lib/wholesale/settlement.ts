import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { esc, sendTelegram } from "../notify/telegram"
import { PartnerRow, ws } from "./core"
import type { OrderItemRow, OrderRow } from "./orders"

/**
 * Деньги по дроп-заказу и ежемесячный взаимозачёт с партнёром.
 *
 * Обычный заказ (предоплата): покупатель партнёра платит нам полную розницу, мы должны партнёру комиссию —
 * розница минус его цена дропа (у Neylonov — 22%).
 * «Заказ с сайта» (отсрочка): деньги у партнёра, он должен нам свою цену дропа.
 * Взаимозачёт: заказы с сайта минус комиссия по обычным заказам. Больше нуля — переводит партнёр, меньше — мы.
 * Доставка СДЭК от магазина: по обычному заказу её платит покупатель вместе с розницей, по заказу с сайта — партнёр.
 * Без комиссии (настройка партнёра для заказов с сайта или отметка в заказе): партнёр должен полную цену покупателя.
 * Распродажа (скидка покупателю от розницы): комиссии партнёру нет, зато его депозит на выкуп пополняется на сумму заказа × множитель.
 * Распродажа со своей ценой: партнёр сам ставит цену продажи. Нам — не больше текущей цены на сайте, всё сверху — его заработок
 * во взаимозачёт (как комиссия). Заказ без заработка пополняет депозит (наша сумма × множитель), с заработком — нет (ТЗ, п. 9.10).
 * Возвращённое в расчёт не входит.
 */
export type OrderMoney = {
  retail: number; drop: number; commission: number; delivery: number
  /** Распродажа: скидка, % и пополнение депозита партнёра; sale_own — распродажа со своей ценой */
  sale_pct: number | null; deposit: number; sale_own?: boolean
  /** Распродажа: от какой суммы считается депозит (× множитель) и сколько продано по распродаже (для плана месяца) */
  deposit_base?: number; sale_retail?: number
  /** Сколько нам должен заплатить покупатель (обычный заказ) или партнёр (заказ с сайта) */
  due: number
}

const r2 = (n: number) => Math.round(n * 100) / 100
const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`

/** Товар распродажи в депозит без заработка (продан не дороже цены на сайте) — пополняет депозит */
export const depositItem = (i: Pick<OrderItemRow, "price" | "retail_price" | "deposit">) => Boolean(i.deposit) && (i.retail_price ?? i.price) <= i.price + 0.001

export function orderMoney(o: Pick<OrderRow, "deferred" | "delivery_cost"> & Partial<Pick<OrderRow, "sale_pct" | "deposit_k" | "no_commission" | "custom_deposit" | "sale_own">>, items: Pick<OrderItemRow, "qty" | "returned_qty" | "price" | "retail_price" | "deposit">[]): OrderMoney {
  const sale = o.sale_pct ?? null
  if (o.sale_own) {
    // Распродажа в депозит (ТЗ, п. 9.10): retail_price — цена продажи партнёра, price — наша часть.
    // Товар распродажи (deposit): нам — не больше цены на сайте; без заработка — в депозит. Обычный товар: нам — цена партнёра, сверху — заработок
    let retail = 0, drop = 0, base = 0, saleRetail = 0
    for (const i of items) {
      const q = i.qty - (i.returned_qty ?? 0)
      if (q <= 0) continue
      drop += q * i.price
      retail += q * Math.max(i.retail_price ?? i.price, i.price)
      if (i.deposit) saleRetail += q * (i.retail_price ?? i.price)
      if (depositItem(i)) base += q * i.price
    }
    const delivery = drop > 0 ? o.delivery_cost ?? 0 : 0
    return {
      retail: r2(retail), drop: r2(drop), commission: r2(retail - drop), delivery, due: r2((o.deferred ? drop : retail) + delivery), sale_pct: null, sale_own: true,
      deposit: r2(base * (o.deposit_k ?? 0)), deposit_base: r2(base), sale_retail: r2(saleRetail),
    }
  }
  let retail = 0, drop = 0
  for (const i of items) {
    const q = i.qty - (i.returned_qty ?? 0)
    if (q <= 0) continue
    drop += q * i.price
    // Распродажа: покупатель платит цену со скидкой, она же — цена в расчёте; комиссии нет
    retail += q * (sale === null && i.retail_price && i.retail_price > i.price ? i.retail_price : i.price)
  }
  // Без комиссии: партнёр (или покупатель) платит полную цену — цена партнёра равна рознице
  if (o.no_commission) drop = retail
  // Своя цена с заработком в депозит: во взаимозачёте комиссии нет (партнёр должен всю цену продажи),
  // его заработок (цена продажи − его цена) — на депозит
  let customDeposit = 0
  if (o.custom_deposit && sale === null) { customDeposit = r2(retail - drop); drop = retail }
  // Всё вернули — и доставку в расчёт не берём
  const delivery = drop > 0 ? o.delivery_cost ?? 0 : 0
  return {
    retail: r2(retail), drop: r2(drop), commission: r2(retail - drop), delivery, due: r2((o.deferred ? drop : retail) + delivery),
    sale_pct: sale, deposit: sale === null ? customDeposit : r2(drop * (o.deposit_k ?? 2)),
    ...(sale === null ? {} : { deposit_base: r2(drop), sale_retail: r2(retail) }),
  }
}

export type SettlementRow = {
  id: string; number: number; partner_ref: string | null; created_at: Date; shipped_at: Date | null; settled_at?: Date | null
  from_site: boolean; deferred: boolean; recipient: string | null; units: number
} & OrderMoney

export type Settlement = {
  to: string
  orders: SettlementRow[]
  /** Заказы с сайта: партнёр должен нам (цена дропа + доставка) */
  site_owed: number
  /** Обычные заказы: комиссия партнёру */
  commission: number
  /** Больше нуля — партнёр переводит нам, меньше — мы партнёру */
  net: number
}

/** Отправленные и ещё не закрытые взаимозачётом дроп-заказы партнёра по дату `to` включительно */
export async function settlement(container: MedusaContainer, partnerId: string, to: Date): Promise<Settlement> {
  const all = (await ws(container).listWholesaleOrders({ partner_id: partnerId, kind: "dropship", status: "shipped" } as never, { take: 5000, order: { created_at: "ASC" } })) as unknown as OrderRow[]
  const end = new Date(to); end.setHours(23, 59, 59, 999)
  const open = all.filter((o) => !o.settled_at && new Date(o.shipped_at ?? o.updated_at) <= end)
  const items = open.length ? ((await ws(container).listWholesaleOrderItems({ order_id: open.map((o) => o.id) }, { take: 20000 })) as unknown as OrderItemRow[]) : []
  const orders: SettlementRow[] = open.map((o) => {
    const its = items.filter((i) => i.order_id === o.id)
    const r = (o.recipient ?? {}) as { name?: string }
    return {
      id: o.id, number: o.number, partner_ref: o.partner_ref, created_at: o.created_at, shipped_at: o.shipped_at,
      from_site: o.from_site, deferred: o.deferred, recipient: r.name ?? null,
      units: its.reduce((a, i) => a + i.qty - (i.returned_qty ?? 0), 0),
      ...orderMoney(o, its),
    }
  }).filter((o) => o.units > 0)
  const site_owed = r2(orders.filter((o) => o.deferred).reduce((a, o) => a + o.due, 0))
  const commission = r2(orders.filter((o) => !o.deferred).reduce((a, o) => a + o.commission, 0))
  return { to: to.toISOString().slice(0, 10), orders, site_owed, commission, net: r2(site_owed - commission) }
}

/** Провести взаимозачёт: заказы закрываются, заказы с сайта отмечаются оплаченными */
export async function closeSettlement(container: MedusaContainer, partner: PartnerRow, to: Date, ids: string[], who: string) {
  const s = await settlement(container, partner.id, to)
  const pick = s.orders.filter((o) => ids.includes(o.id))
  if (!pick.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Нет заказов для взаимозачёта")
  const now = new Date()
  const site = r2(pick.filter((o) => o.deferred).reduce((a, o) => a + o.due, 0))
  const commission = r2(pick.filter((o) => !o.deferred).reduce((a, o) => a + o.commission, 0))
  const net = r2(site - commission)
  const text = `Взаимозачёт: заказы с сайта ${rub(site)} − комиссия ${rub(commission)} = ${net >= 0 ? `партнёр переводит ${rub(net)}` : `переводим партнёру ${rub(-net)}`}`
  const rows = (await ws(container).listWholesaleOrders({ id: pick.map((o) => o.id) })) as unknown as OrderRow[]
  for (const o of rows) {
    await ws(container).updateWholesaleOrders({
      id: o.id, settled_at: now, ...(o.deferred && !o.paid_at ? { paid_at: now } : {}),
      history: [...(o.history ?? []), { at: now.toISOString(), who, text }].slice(-200) as never,
    })
  }
  await ws(container).createWholesaleSettlements({
    partner_id: partner.id, period_to: s.to, site_owed: site, commission, net, orders: pick.length, order_ids: pick.map((o) => o.number) as never, who,
  })
  await sendTelegram([
    `<b>Взаимозачёт с ${esc(partner.company)}</b> по ${s.to.split("-").reverse().join(".")}`,
    `Заказов: ${pick.length} (с сайта ${pick.filter((o) => o.deferred).length}, обычных ${pick.filter((o) => !o.deferred).length})`,
    `Заказы с сайта: ${rub(site)}`,
    `Комиссия партнёру: ${rub(commission)}`,
    net >= 0 ? `<b>Партнёр переводит нам ${rub(net)}</b>` : `<b>Переводим партнёру ${rub(-net)}</b>`,
  ].join("\n"), container.resolve(ContainerRegistrationKeys.LOGGER))
  return { site_owed: site, commission, net, orders: pick.length }
}

// ——— Депозит на выкуп ———

export type DepositEntry = { id: string; amount: number; kind: "sale" | "buyout" | "adjust"; order_id: string | null; order_number: number | null; note: string | null; created_at: Date }

export async function depositOf(container: MedusaContainer, partnerId: string): Promise<{ balance: number; entries: DepositEntry[] }> {
  const rows = (await ws(container).listWholesaleDeposits({ partner_id: partnerId }, { take: 5000, order: { created_at: "DESC" } })) as unknown as (DepositEntry & { order_id: string | null })[]
  const ids = [...new Set(rows.map((r) => r.order_id).filter((x): x is string => !!x))]
  const nums = new Map(ids.length ? (await ws(container).listWholesaleOrders({ id: ids }, { select: ["id", "number"] })).map((o) => [o.id, o.number]) : [])
  return {
    balance: r2(rows.reduce((a, r) => a + r.amount, 0)),
    entries: rows.map((r) => ({ id: r.id, amount: r.amount, kind: r.kind, order_id: r.order_id, order_number: r.order_id ? nums.get(r.order_id) ?? null : null, note: r.note, created_at: r.created_at })),
  }
}

/** Запись в депозит: + пополнение, − списание (выкуп). Списать больше остатка нельзя */
export async function addDeposit(container: MedusaContainer, partnerId: string, e: { amount: number; kind: DepositEntry["kind"]; order_id?: string | null; note?: string | null; who: string }) {
  const amount = r2(Number(e.amount))
  if (!Number.isFinite(amount) || amount === 0) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Укажите сумму")
  if (e.kind === "buyout" && amount < 0) {
    const { balance } = await depositOf(container, partnerId)
    if (balance + amount < -0.005) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `На депозите только ${rub(balance)}`)
  }
  await ws(container).createWholesaleDeposits({ partner_id: partnerId, amount, kind: e.kind, order_id: e.order_id ?? null, note: e.note?.trim().slice(0, 500) || null, who: e.who })
  return depositOf(container, partnerId)
}

/** История взаимозачётов партнёра */
export async function settlementsOf(container: MedusaContainer, partnerId: string) {
  return ws(container).listWholesaleSettlements({ partner_id: partnerId }, { take: 200, order: { created_at: "DESC" } })
}

// ——— План распродажи за месяц ———

/** Начало текущего месяца по Москве */
export function moscowMonthStart(now = new Date()): Date {
  const msk = new Date(now.getTime() + 3 * 3_600_000)
  return new Date(Date.UTC(msk.getUTCFullYear(), msk.getUTCMonth(), 1) - 3 * 3_600_000)
}

const isSaleOrder = (o: Pick<OrderRow, "sale_pct" | "sale_own">) => o.sale_pct !== null || Boolean(o.sale_own)

/** Продажи по распродаже за месяц (что заплатил покупатель, без возвратов) — отправленные заказы, кроме `skip` */
export async function saleMonth(container: MedusaContainer, partnerId: string, skip?: string) {
  const from = moscowMonthStart()
  const all = (await ws(container).listWholesaleOrders({ partner_id: partnerId, kind: "dropship", status: "shipped" } as never, { take: 5000 })) as unknown as OrderRow[]
  const orders = all.filter((o) => o.id !== skip && isSaleOrder(o) && o.shipped_at && new Date(o.shipped_at) >= from)
  const items = orders.length ? ((await ws(container).listWholesaleOrderItems({ order_id: orders.map((o) => o.id) }, { take: 20000 })) as unknown as OrderItemRow[]) : []
  const rows = orders.map((o) => ({ order: o, money: orderMoney(o, items.filter((i) => i.order_id === o.id)) }))
  return { rows, total: r2(rows.reduce((a, r) => a + (r.money.sale_retail ?? r.money.retail), 0)) }
}

/**
 * План распродажи (ТЗ, п. 9.10): партнёр за месяц продал по распродаже на deposit_high_from ₽ и больше — множитель депозита
 * deposit_k_high за весь месяц. Заказам месяца, уже отправленным с меньшим множителем, депозит доначисляется.
 * Возвращает множитель для отправляемого заказа. Заказы с заработком (множитель 0) не трогаем.
 */
export async function salePlanK(container: MedusaContainer, partner: PartnerRow, order: OrderRow, orderRetail: number, who: string): Promise<number | null> {
  const k = order.deposit_k
  const high = partner.deposit_k_high, from = partner.deposit_high_from
  if (!partner.deposit_enabled || !high || !from || !k || k >= high) return k
  const month = await saleMonth(container, partner.id, order.id)
  if (month.total + orderRetail < from) return k
  for (const { order: o, money } of month.rows) {
    if (!o.deposit_k || o.deposit_k >= high) continue
    const add = r2((money.deposit_base ?? money.drop) * (high - o.deposit_k))
    if (add > 0) await addDeposit(container, partner.id, { amount: add, kind: "sale", order_id: o.id, note: `План распродажи ${rub(from)} за месяц выполнен: × ${high} вместо × ${o.deposit_k}`, who })
    await ws(container).updateWholesaleOrders({ id: o.id, deposit_k: high, history: [...(o.history ?? []), { at: new Date().toISOString(), who, text: `План распродажи выполнен: депозит × ${high}` }].slice(-200) as never })
  }
  return high
}
