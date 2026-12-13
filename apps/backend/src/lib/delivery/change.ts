import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

/**
 * Смена способа доставки заказа сайта из админки: пункт выдачи СДЭК, город, курьер, Почта, самовывоз.
 * Можно, пока по заказу нет действующего отправления. Цена доставки в заказе не меняется:
 * если она должна стать другой — доплату или возврат разницы оформляют отдельно.
 */

export const DELIVERY_CODES = ["pickup", "omsk-courier", "cdek-pvz", "cdek-door", "pochta"] as const
export type DeliveryCode = (typeof DELIVERY_CODES)[number]

export type DeliveryInput = {
  code: DeliveryCode
  city?: string | null
  city_code?: number | null
  region?: string | null
  pvz_code?: string | null
  pvz_address?: string | null
  address?: string | null
  postal_code?: string | null
}

const PICKUP_ADDRESS = "Омск, ул. Партизанская, 5а/8"
const s = (v: unknown, n = 200) => (typeof v === "string" ? v.trim().slice(0, n) : "")
const bad = (m: string) => new MedusaError(MedusaError.Types.INVALID_DATA, m)

/** Адрес доставки и данные способа доставки — как их записывает оформление заказа на сайте */
export function deliveryPatch(input: DeliveryInput): {
  address: { address_1: string; city: string; province?: string | null; postal_code?: string | null }
  data: Record<string, unknown>
  summary: string
} {
  const city = s(input.city, 100)
  const address = s(input.address)
  const postal = s(input.postal_code, 6)
  switch (input.code) {
    case "pickup":
      return { address: { address_1: `Самовывоз: ${PICKUP_ADDRESS}`, city: "Омск", province: "Омская обл.", postal_code: null }, data: {}, summary: "самовывоз из магазина" }
    case "omsk-courier":
      if (address.length < 5) throw bad("Укажите адрес доставки")
      return { address: { address_1: address, city: "Омск", province: "Омская обл.", postal_code: null }, data: {}, summary: `курьер по Омску, ${address}` }
    case "cdek-pvz": {
      const code = s(input.pvz_code, 20)
      const cityCode = Number(input.city_code)
      if (!cityCode || !city) throw bad("Выберите город из списка")
      if (!code) throw bad("Выберите пункт выдачи СДЭК")
      const pvz = s(input.pvz_address)
      return {
        address: { address_1: `ПВЗ СДЭК ${code}: ${pvz}`, city, postal_code: postal || null, ...(input.region ? { province: s(input.region, 100) } : {}) },
        data: { city_code: cityCode, city, pvz_code: code, pvz_address: pvz || null },
        summary: `СДЭК, пункт выдачи ${code} (${city}, ${pvz})`,
      }
    }
    case "cdek-door": {
      const cityCode = Number(input.city_code)
      if (!cityCode || !city) throw bad("Выберите город из списка")
      if (address.length < 5) throw bad("Укажите адрес: улица, дом, квартира")
      return {
        address: { address_1: address, city, postal_code: postal || null, ...(input.region ? { province: s(input.region, 100) } : {}) },
        data: { city_code: cityCode, city, pvz_code: null, pvz_address: null },
        summary: `СДЭК, курьер (${city}, ${address})`,
      }
    }
    case "pochta":
      if (!/^\d{6}$/.test(postal)) throw bad("Укажите индекс — 6 цифр")
      if (!city) throw bad("Укажите город")
      if (address.length < 5) throw bad("Укажите адрес или отделение")
      return { address: { address_1: address, city, postal_code: postal, ...(input.region ? { province: s(input.region, 100) } : {}) }, data: { postal_code: postal }, summary: `Почта России (${postal}, ${city}, ${address})` }
    default:
      throw bad("Выберите способ доставки")
  }
}

type OrderRow = {
  id: string
  display_id: number
  metadata: Record<string, unknown> | null
  shipping_address: ({ id: string } & Record<string, unknown>) | null
  shipping_methods: { id: string; name: string; amount: number; shipping_option_id: string | null; data: Record<string, unknown> | null }[] | null
  fulfillments: { id: string; canceled_at: string | null }[] | null
}

type OptionRow = { id: string; name: string; type?: { code?: string } | null }

async function load(container: MedusaContainer, orderId: string) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: ["id", "display_id", "metadata", "shipping_address.*", "shipping_methods.id", "shipping_methods.name", "shipping_methods.amount",
      "shipping_methods.shipping_option_id", "shipping_methods.data", "fulfillments.id", "fulfillments.canceled_at"],
    filters: { id: orderId },
  })
  const order = data[0] as unknown as OrderRow | undefined
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Заказ не найден")
  return order
}

/** Способы доставки магазина (по коду типа), кроме возвратных */
async function options(container: MedusaContainer): Promise<Map<DeliveryCode, OptionRow>> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "shipping_option", fields: ["id", "name", "type.code", "rules.attribute", "rules.value"] })
  const out = new Map<DeliveryCode, OptionRow>()
  for (const o of data as unknown as (OptionRow & { rules?: { attribute: string; value: string }[] })[]) {
    if (o.rules?.some((r) => r.attribute === "is_return" && String(r.value) === "true")) continue
    const code = o.type?.code as DeliveryCode | undefined
    if (code && DELIVERY_CODES.includes(code) && !out.has(code)) out.set(code, o)
  }
  return out
}

/** Что показать в блоке «Доставка» заказа: текущий способ, можно ли менять, какие способы есть */
export async function orderDelivery(container: MedusaContainer, orderId: string) {
  const order = await load(container, orderId)
  const opts = await options(container)
  const method = order.shipping_methods?.[0] ?? null
  const code = method ? [...opts].find(([, o]) => o.id === method.shipping_option_id)?.[0] ?? null : null
  const active = (order.fulfillments ?? []).filter((f) => !f.canceled_at).length
  const a = order.shipping_address
  return {
    comment: typeof order.metadata?.comment === "string" && order.metadata.comment.trim() ? order.metadata.comment.trim() : null,
    method: method ? { name: method.name, amount: Number(method.amount ?? 0), code, data: method.data ?? {} } : null,
    address: a ? { address_1: (a.address_1 as string) ?? "", city: (a.city as string) ?? "", postal_code: (a.postal_code as string) ?? "" } : null,
    editable: Boolean(method) && active === 0,
    reason: !method ? "В заказе нет способа доставки" : active ? "По заказу уже создано отправление. Чтобы поменять доставку, сначала отмените отправление (внизу заказа, «···» → «Отменить»)" : null,
    options: [...opts].map(([c, o]) => ({ code: c, name: o.name })),
  }
}

export async function changeOrderDelivery(container: MedusaContainer, orderId: string, input: DeliveryInput, who: string) {
  const order = await load(container, orderId)
  if ((order.fulfillments ?? []).some((f) => !f.canceled_at)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "По заказу уже создано отправление — сначала отмените его, потом меняйте доставку")
  }
  const method = order.shipping_methods?.[0]
  if (!method) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "В заказе нет способа доставки")
  const option = (await options(container)).get(input.code)
  if (!option) throw bad("Такого способа доставки нет в настройках магазина")
  const patch = deliveryPatch(input)

  const orders = container.resolve(Modules.ORDER)
  const before = `${method.name}: ${order.shipping_address?.city ?? ""}, ${order.shipping_address?.address_1 ?? ""}`
  await orders.updateOrderShippingMethods([{ id: method.id, name: option.name, shipping_option_id: option.id, data: patch.data }])
  if (order.shipping_address?.id) {
    await orders.updateOrderAddresses([{ id: order.shipping_address.id, ...patch.address }])
  }
  // История в заказе: кто, когда и как поменял доставку
  const log = Array.isArray(order.metadata?.delivery_changes) ? (order.metadata!.delivery_changes as unknown[]) : []
  await orders.updateOrders([{
    id: order.id,
    metadata: { ...(order.metadata ?? {}), delivery_changes: [...log, { at: new Date().toISOString(), who, from: before, to: patch.summary }].slice(-20) },
  }])
  container.resolve(ContainerRegistrationKeys.LOGGER).info(`Заказ #${order.display_id}: доставка изменена (${who}) — ${patch.summary}`)
  return orderDelivery(container, orderId)
}
