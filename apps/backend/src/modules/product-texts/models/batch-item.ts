import { model } from "@medusajs/framework/utils"

/** Строка партии: один товар, одно описание */
const ProductTextBatchItem = model.define("product_text_batch_item", {
  id: model.id({ prefix: "pti" }).primaryKey(),
  batch_id: model.text().index(),
  product_id: model.text().index(),
  position: model.number(),
  /** Описание на сайте, когда готовили строку. К публикации стало другим — товар пропускается */
  expected: model.text().nullable(),
  next: model.text(),
  /** Согласованный текст: отличается от next — строку надо показать владельцу снова */
  approved_next: model.text().nullable(),
  /** Название, бренд, категория, цвет и характеристики, по которым владелец согласовал текст. К публикации стали другими — status = recheck */
  facts: model.json().nullable(),
  /** pending, applied, skipped, error, reverted, recheck */
  status: model.text().default("pending"),
  /** Почему пропущен, не записан или не возвращён */
  reason: model.text().nullable(),
  version_id: model.text().nullable(),
  revert_version_id: model.text().nullable(),
})

export default ProductTextBatchItem
