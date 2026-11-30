import { model } from "@medusajs/framework/utils"

/**
 * Начисление с заказа. pending — ждём получения и срока возврата; confirmed — можно выплатить; paid — выплачено; canceled — отмена/возврат.
 * source: link — по ссылке, promo — по промокоду.
 */
const AffiliateCommission = model.define("affiliate_commission", {
  id: model.id({ prefix: "afm" }).primaryKey(),
  partner_id: model.text().index(),
  order_id: model.text().unique(),
  order_number: model.number(),
  source: model.enum(["link", "promo"]),
  sub: model.text().nullable(),
  /** Сумма товаров (без доставки, после скидок): обычные и аутлет */
  goods: model.float(),
  outlet_goods: model.float().default(0),
  rate: model.float(),
  outlet_rate: model.float(),
  amount: model.float(),
  status: model.enum(["pending", "confirmed", "paid", "canceled"]).default("pending"),
  /** Когда покупатель получил заказ; после него + срок возврата — подтверждение */
  delivered_at: model.dateTime().nullable(),
  confirmed_at: model.dateTime().nullable(),
  payout_id: model.text().nullable(),
  note: model.text().nullable(),
})

export default AffiliateCommission
