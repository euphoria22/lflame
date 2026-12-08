import { model } from "@medusajs/framework/utils"

/**
 * Шаблон условий заказа по брендам (опт). Шаблон «по умолчанию» действует для всех партнёров,
 * у кого не выбран свой; партнёру можно назначить другой шаблон или «без условий».
 * rules: [{ brand, min, with_brands, with_pct, mode }] — см. lib/wholesale/terms.ts
 */
const WholesaleTermsTemplate = model.define("wholesale_terms_template", {
  id: model.id({ prefix: "wtt" }).primaryKey(),
  name: model.text(),
  is_default: model.boolean().default(false),
  rules: model.json().nullable(),
})

export default WholesaleTermsTemplate
