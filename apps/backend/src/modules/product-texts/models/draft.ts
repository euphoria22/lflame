import { model } from "@medusajs/framework/utils"

/**
 * Отложенный вариант (ТЗ, п. 9.12): сотрудник сохранял текст из устаревшей вкладки. На сайт он не попал и чужую правку не затёр,
 * но не потерян — его сравнивают с текущим в «Истории текстов». По одному на поле товара и сотрудника
 */
const ProductTextDraft = model.define("product_text_draft", {
  id: model.id({ prefix: "ptd" }).primaryKey(),
  product_id: model.text().index(),
  field: model.text(),
  text: model.text(),
  /** Текст, поверх которого правили; null — вкладка его не прислала */
  base: model.text().nullable(),
  actor_id: model.text(),
  actor_name: model.text().nullable(),
})

export default ProductTextDraft
