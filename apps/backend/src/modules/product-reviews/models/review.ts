import { model } from "@medusajs/framework/utils"

/**
 * Отзыв на товар (ТЗ, п. 9.9): звёзды 1–5, текст, «как сел размер».
 * status: pending — ждёт проверки, published — виден на сайте, rejected — отклонён.
 * verified — покупатель заказывал этот товар на сайте.
 */
const ProductReview = model.define("product_review", {
  id: model.id({ prefix: "prev" }).primaryKey(),
  product_id: model.text().index(),
  customer_id: model.text().index(),
  name: model.text(),
  rating: model.number(),
  text: model.text(),
  size_fit: model.text().nullable(),
  verified: model.boolean().default(false),
  status: model.text().default("pending").index(),
  reply: model.text().nullable(),
  moderated_by: model.text().nullable(),
})

export default ProductReview
