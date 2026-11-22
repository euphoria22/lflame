import { model } from "@medusajs/framework/utils"

/**
 * Правило оптовой цены. partner_id пустой — общее правило для всех партнёров.
 * brand / category пустые — на все бренды / категории. Действует самое точное правило (см. lib/wholesale/pricing.ts).
 * mode: markup_cost — наценка на закупку, %; discount_retail — скидка от розничной цены, %.
 */
const WholesalePriceRule = model.define("wholesale_price_rule", {
  id: model.id({ prefix: "wpr" }).primaryKey(),
  partner_id: model.text().index().nullable(),
  brand: model.text().nullable(),
  category: model.text().nullable(),
  mode: model.enum(["markup_cost", "discount_retail"]),
  value: model.float(),
})

export default WholesalePriceRule
