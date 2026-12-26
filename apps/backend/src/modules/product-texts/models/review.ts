import { model } from "@medusajs/framework/utils"

/**
 * «Описание проверено» (ТЗ, п. 9.12): проверенный текст не возвращается в «Нужно описание» из-за длины или повтора,
 * пока не изменились сам текст или исходные данные (facts: название, бренд, категория, цвет, характеристики).
 */
const ProductTextReview = model.define("product_text_review", {
  id: model.id({ prefix: "ptr" }).primaryKey(),
  product_id: model.text().unique(),
  description: model.text(),
  facts: model.json(),
  reviewed_by: model.text().nullable(),
  reviewed_at: model.dateTime(),
})

export default ProductTextReview
