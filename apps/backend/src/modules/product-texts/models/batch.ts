import { model } from "@medusajs/framework/utils"

/** Партия описаний старого каталога (ТЗ, п. 9.12): «было — станет», публикует и откатывает только владелец */
const ProductTextBatch = model.define("product_text_batch", {
  id: model.id({ prefix: "ptb" }).primaryKey(),
  name: model.text(),
  /** Растёт при каждой правке строк: согласовать и опубликовать можно только ту редакцию, которую владелец видел */
  revision: model.number().default(1),
  approved_revision: model.number().nullable(),
  approved_by: model.text().nullable(),
  approved_at: model.dateTime().nullable(),
  created_by: model.text().nullable(),
})

export default ProductTextBatch
