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
 * Возвращённое в расчёт не входит.
 */
export type OrderMoney = {
  retail: number; drop: number; commission: number; delivery: number
  /** Сколько нам должен заплатить покупатель (обычный заказ) или партнёр (заказ с сайта) */
  due: number
}

const r2 = (n: number) => Math.round(n * 100) / 100
const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`

export function orderMoney(o: Pick<OrderRow, "deferred" | "delivery_cost">, items: Pick<OrderItemRow, "qty" | "returned_qty" | "price" | "retail_price">[]): OrderMoney {
  let retail = 0, drop = 0
  for (const i of items) {
    const q = i.qty - (i.returned_qty ?? 0)
    if (q <= 0) continue
    drop += q * i.price
    retail += q * (i.retail_price && i.retail_price > i.price ? i.retail_price : i.price)
  }
  // Всё вернули — и доставку в расчёт не берём
  const delivery = drop > 0 ? o.delivery_cost ?? 0 : 0
  return { retail: r2(retail), drop: r2(drop), commission: r2(retail - drop), delivery, due: r2((o.deferred ? drop : retail) + delivery) }
}

export type SettlementRow = {
  id: string; number: number; partner_ref: string | null; created_at: Date; shipped_at: Date | null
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
  await sendTelegram([
    `<b>Взаимозачёт с ${esc(partner.company)}</b> по ${s.to.split("-").reverse().join(".")}`,
    `Заказов: ${pick.length} (с сайта ${pick.filter((o) => o.deferred).length}, обычных ${pick.filter((o) => !o.deferred).length})`,
    `Заказы с сайта: ${rub(site)}`,
    `Комиссия партнёру: ${rub(commission)}`,
    net >= 0 ? `<b>Партнёр переводит нам ${rub(net)}</b>` : `<b>Переводим партнёру ${rub(-net)}</b>`,
  ].join("\n"), container.resolve(ContainerRegistrationKeys.LOGGER))
  return { site_owed: site, commission, net, orders: pick.length }
}
