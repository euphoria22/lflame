import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"

import { onOrderCanceled, onOrderDelivered, onOrderPlaced } from "../lib/affiliate/core"
import { orderIdByFulfillment } from "../lib/notify/order-notify"

/** Партнёрская программа: заказ оформлен → начисление партнёру; получен → отсчёт срока возврата; отменён → отмена */
export default async function affiliateOrders({ event, container }: SubscriberArgs<{ id: string }>) {
  try {
    if (event.name === "order.placed") await onOrderPlaced(container, event.data.id)
    else if (event.name === "delivery.created") {
      const orderId = await orderIdByFulfillment(container, event.data.id)
      if (orderId) await onOrderDelivered(container, orderId)
    } else if (event.name === "order.canceled") await onOrderCanceled(container, event.data.id)
  } catch (e) {
    container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Партнёрка: ${event.name} ${event.data.id}: ${(e as Error).message}`)
  }
}

export const config: SubscriberConfig = { event: ["order.placed", "delivery.created", "order.canceled"] }
