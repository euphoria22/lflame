import { SubscriberConfig } from "@medusajs/framework"

import { resetWholesaleCatalog } from "../lib/wholesale/catalog"

/**
 * Каталог b2b пересобирается, только когда данные правда поменялись: товар, цена, остаток, заказ в рознице.
 * Сброс — лишь отметка «устарел»: сборка будет при следующем заходе партнёра (нет партнёров — нет нагрузки),
 * а тысячи событий синхронизации с МС дают одну сборку.
 */
export default async function wholesaleCatalogReset() {
  resetWholesaleCatalog()
}

export const config: SubscriberConfig = {
  event: [
    "product.created", "product.updated", "product.deleted",
    "product-variant.created", "product-variant.updated", "product-variant.deleted",
    "product-category.updated", "brand.updated",
    "inventory-level.created", "inventory-level.updated",
    // Розничный заказ резервирует остаток, отмена — возвращает
    "order.placed", "order.canceled",
  ],
}
