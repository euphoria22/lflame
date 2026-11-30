import { model } from "@medusajs/framework/utils"

/**
 * Правило оптовой цены. partner_id пустой — общее правило для всех партнёров.
 * brand / category пустые — на все бренды / категории. Действует самое точное правило (см. lib/wholesale/pricing.ts).
 * scope: wholesale — только для опта, dropship — только для дропшиппинга, пусто — для обоих.
 * preorder: true — только для товаров на предзаказ (например, другая скидка на дроп-предзаказы).
 * mode: markup_cost — наценка на закупку, %; discount_retail — скидка от розничной цены, %.
 */
const WholesalePriceRule = model.define("wholesale_price_rule", {
  id: model.id({ prefix: "wpr" }).primaryKey(),
  partner_id: model.text().index().nullable(),
  brand: model.text().nullable(),
  category: model.text().nullable(),
  scope: model.enum(["wholesale", "dropship"]).nullable(),
  preorder: model.boolean().default(false),
  mode: model.enum(["markup_cost", "discount_retail"]),
  value: model.float(),
})

export default WholesalePriceRule
