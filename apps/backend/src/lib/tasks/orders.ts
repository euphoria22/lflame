import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { isPreorderVariant } from "../catalog/preorder"

/**
 * Заказы сайта на «Главной» (ТЗ, п. 9.2): что собрать, что отправить, что ждёт самовывоза, где проблема у СДЭК.
 * Предзаказы (товар с пометкой «Предзаказ») собирать не нужно — они идут отдельной строкой.
 */

type Item = {
  title?: string | null; product_title?: string | null; variant_title?: string | null; variant_id?: string | null; quantity?: unknown
  detail?: { fulfilled_quantity?: unknown; shipped_quantity?: unknown } | null
  variant?: { product?: { metadata?: Record<string, unknown> | null } | null } | null
}
type Fulfillment = { id: string; created_at?: string | Date; shipped_at?: string | Date | null; delivered_at?: string | Date | null; canceled_at?: string | Date | null; provider_id?: string | null; data?: Record<string, unknown> | null }
type Row = {
  id: string; display_id: number; status: string; created_at: string | Date
  shipping_address?: { first_name?: string | null; last_name?: string | null; city?: string | null } | null
  shipping_methods?: { name?: string | null }[] | null
  payment_collections?: { captured_amount?: unknown; refunded_amount?: unknown }[] | null
  items?: Item[] | null
  fulfillments?: Fulfillment[] | null
}

export type HomeOrder = {
  id: string; number: number; created_at: string; customer: string; city: string; delivery: string
  items: { title: string; size: string; qty: number; preorder: boolean }[]
  days: number; status?: string
}

const n = (v: unknown) => {
  const x = Number(typeof v === "object" && v !== null && "numeric" in (v as object) ? (v as { numeric: unknown }).numeric : v)
  return Number.isFinite(x) ? x : 0
}
const days = (d: string | Date | undefined | null) => (d ? Math.floor((Date.now() - new Date(d).getTime()) / 86400_000) : 0)

/** Статусы СДЭК, при которых нужно вмешаться */
const CDEK_PROBLEM = new Set(["INVALID", "NOT_DELIVERED", "RETURNED_TO_SENDER_CITY_WAREHOUSE", "RETURNED_TO_RECIPIENT_CITY_WAREHOUSE"])
/** Посылка в пункте выдачи дольше стольких дней — напомнить покупателю */
export const PICKUP_POINT_DAYS = 5
/** Самовывоз из магазина: заказ лежит дольше стольких дней — позвонить */
export const PICKUP_SHOP_DAYS = 3

/** Оплата полностью возвращена: вернули не меньше, чем получили (и получали что-то) */
export function fullyRefunded(o: { payment_collections?: { captured_amount?: unknown; refunded_amount?: unknown }[] | null }): boolean {
  const pcs = o.payment_collections ?? []
  const captured = pcs.reduce((a, p) => a + n(p.captured_amount), 0)
  const refunded = pcs.reduce((a, p) => a + n(p.refunded_amount), 0)
  return captured > 0 && refunded >= captured
}

export async function homeOrders(c: MedusaContainer) {
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: [
      "id", "display_id", "status", "created_at",
      "shipping_address.first_name", "shipping_address.last_name", "shipping_address.city", "shipping_methods.name",
      "items.title", "items.product_title", "items.variant_title", "items.quantity", "items.detail.fulfilled_quantity", "items.detail.shipped_quantity",
      "items.variant_id", "items.variant.product.metadata",
      "payment_collections.amount", "payment_collections.captured_amount", "payment_collections.refunded_amount",
      "fulfillments.id", "fulfillments.created_at", "fulfillments.shipped_at", "fulfillments.delivered_at", "fulfillments.canceled_at", "fulfillments.provider_id", "fulfillments.data",
    ],
    filters: { created_at: { $gte: new Date(Date.now() - 60 * 86400_000) } },
    pagination: { take: 1000, order: { created_at: "ASC" } },
  })
  const pack: HomeOrder[] = [], ship: HomeOrder[] = [], pickup: HomeOrder[] = [], preorder: HomeOrder[] = [], problems: HomeOrder[] = []
  for (const o of data as unknown as Row[]) {
    if (["canceled", "draft", "archived", "completed"].includes(o.status)) continue
    // Деньги вернули полностью, а заказ не отменили (возврат через оплату): собирать и отправлять нечего
    if (fullyRefunded(o)) continue
    const a = o.shipping_address ?? {}
    const delivery = o.shipping_methods?.[0]?.name ?? ""
    const isPickup = /самовывоз/i.test(delivery)
    const items = (o.items ?? []).map((i) => ({
      title: i.product_title ?? i.title ?? "Товар", size: i.variant_title ?? "", qty: n(i.quantity),
      left: n(i.quantity) - n(i.detail?.fulfilled_quantity), preorder: isPreorderVariant(i.variant?.product?.metadata, i.variant_id),
    }))
    const base: HomeOrder = {
      id: o.id, number: o.display_id, created_at: new Date(o.created_at).toISOString(),
      customer: [a.first_name, a.last_name].filter(Boolean).join(" "), city: a.city ?? "", delivery,
      items: items.map(({ left: _l, ...i }) => i), days: days(o.created_at),
    }
    const active = (o.fulfillments ?? []).filter((f) => !f.canceled_at)
    // Проблема СДЭК — отдельно, даже если заказ уже отправлен
    for (const f of active) {
      const st = String(f.data?.cdek_status ?? "")
      const at = f.data?.cdek_status_at as string | undefined
      if (f.data?.cdek_error) problems.push({ ...base, status: `Ошибка СДЭК: ${String(f.data.cdek_error).slice(0, 160)}` })
      else if (CDEK_PROBLEM.has(st)) problems.push({ ...base, status: String(f.data?.cdek_status_name ?? st) })
      else if (st === "ACCEPTED_AT_PICK_UP_POINT" && days(at) >= PICKUP_POINT_DAYS) problems.push({ ...base, status: `В пункте выдачи ${days(at)} дн. — покупатель не забирает`, days: days(at) })
    }
    const waiting = items.filter((i) => i.left > 0)
    if (waiting.length) {
      // Собирать нечего, если ждут только предзаказы
      if (waiting.every((i) => i.preorder)) preorder.push(base)
      else pack.push(base)
      continue
    }
    const notSent = active.filter((f) => !f.shipped_at && !f.delivered_at)
    if (!notSent.length) continue
    if (isPickup) pickup.push({ ...base, days: days(notSent[0].created_at) })
    else ship.push(base)
  }
  return { pack, ship, pickup, preorder, problems, pickup_shop_days: PICKUP_SHOP_DAYS }
}
