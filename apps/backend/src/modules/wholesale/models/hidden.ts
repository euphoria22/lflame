import { model } from "@medusajs/framework/utils"

/**
 * Что не показывать в оптовом кабинете. partner_id пустой — скрыто для всех партнёров.
 * kind: brand — бренд (handle), category — категория (handle), product — товар (id).
 */
const WholesaleHidden = model.define("wholesale_hidden", {
  id: model.id({ prefix: "wh" }).primaryKey(),
  partner_id: model.text().index().nullable(),
  kind: model.enum(["brand", "category", "product"]),
  value: model.text(),
})

export default WholesaleHidden
