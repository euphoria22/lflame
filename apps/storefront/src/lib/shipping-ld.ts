import type { ShopOptions } from "./catalog"

/**
 * Условия доставки в микроразметке (ТЗ, п. 7.7). Только то, что известно точно: порог бесплатной доставки — из настроек
 * магазина («Доставка и оплата»), сроки СДЭК до пункта выдачи — со страницы «Доставка». Ниже порога цену считает
 * перевозчик по адресу и весу, поэтому суммы в разметке нет — выдумывать её нельзя.
 */
type Free = Pick<ShopOptions, "free_shipping_from" | "free_shipping_methods">

const RUSSIA = { "@type": "DefinedRegion", addressCountry: "RU" }
const ZERO = { "@type": "MonetaryAmount", value: 0, currency: "RUB" }
/** СДЭК до пункта выдачи: 1–6 рабочих дней */
const TRANSIT = { "@type": "QuantitativeValue", minValue: 1, maxValue: 6, unitCode: "DAY" }
/** Вещь из наличия передаём перевозчику в день заказа или на следующий рабочий день (подтверждено владельцем 26.12.2026) */
const HANDLING = { "@type": "QuantitativeValue", minValue: 0, maxValue: 1, unitCode: "DAY" }
const isFree = (o: Free) => o.free_shipping_from > 0 && o.free_shipping_methods.includes("cdek-pvz")

/**
 * У размера: доставка по России; цена — только если он сам дотягивает до бесплатной доставки.
 * Срок передачи перевозчику — только у вещи в наличии: предзаказ ещё едет, распроданное не отправляем.
 */
export function offerShipping(price: number, o: Free, inStock: boolean) {
  return {
    "@type": "OfferShippingDetails",
    shippingDestination: RUSSIA,
    deliveryTime: { "@type": "ShippingDeliveryTime", ...(inStock ? { handlingTime: HANDLING } : {}), transitTime: TRANSIT },
    ...(isFree(o) && price >= o.free_shipping_from ? { shippingRate: ZERO } : {}),
  }
}

/** У магазина: бесплатно по России от суммы заказа */
export function storeShipping(o: Free) {
  if (!isFree(o)) return {}
  return {
    hasShippingService: {
      "@type": "ShippingService",
      name: "Доставка по России до пункта выдачи СДЭК",
      shippingConditions: {
        "@type": "ShippingConditions",
        shippingDestination: RUSSIA,
        orderValue: { "@type": "MonetaryAmount", minValue: o.free_shipping_from, currency: "RUB" },
        shippingRate: ZERO,
        transitTime: { "@type": "ServicePeriod", duration: TRANSIT },
      },
    },
  }
}
