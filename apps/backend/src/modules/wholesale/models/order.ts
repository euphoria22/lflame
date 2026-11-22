import { model } from "@medusajs/framework/utils"

/**
 * Оптовая заявка. Статусы: new — пришла, approved — одобрена и зарезервирована в МС, confirmed — состав и цены согласованы,
 * paid — оплачена, shipped — отгружена, canceled — отменена.
 * payment: cash — наличные (цена без наценки), transfer — перевод на счёт юрлица (+ наценка из настроек).
 */
export const WholesaleOrder = model.define("wholesale_order", {
  id: model.id({ prefix: "wo" }).primaryKey(),
  number: model.number().unique(),
  partner_id: model.text().index(),
  status: model.enum(["new", "approved", "confirmed", "paid", "shipped", "canceled"]).default("new"),
  payment: model.enum(["cash", "transfer"]),
  comment: model.text().nullable(),
  manager_note: model.text().nullable(),
  total: model.float().default(0),
  units: model.number().default(0),
  ms_order_id: model.text().nullable(),
  /** Когда заказ в МС менялся в последний раз (по данным МС): чтобы не перезаписывать свежие правки */
  ms_updated: model.text().nullable(),
  ms_error: model.text().nullable(),
  /** История: [{ at, who, text }] */
  history: model.json().nullable(),
})

export const WholesaleOrderItem = model.define("wholesale_order_item", {
  id: model.id({ prefix: "woi" }).primaryKey(),
  order_id: model.text().index(),
  variant_id: model.text().nullable(),
  product_id: model.text().nullable(),
  handle: model.text().nullable(),
  title: model.text(),
  brand: model.text().nullable(),
  size: model.text().nullable(),
  sku: model.text().nullable(),
  image: model.text().nullable(),
  qty: model.number(),
  /** Цена за штуку для выбранного способа оплаты, ₽ */
  price: model.float(),
  retail_price: model.float().nullable(),
  /** Позиция в МС (модификация или товар): для сопоставления при синхронизации */
  ms_assortment: model.text().nullable(),
})
