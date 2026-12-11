import { model } from "@medusajs/framework/utils"

/** Сегменты клиентов (ТЗ, п. 9.6): saved — сохранённые сегменты; shop-index — состав покупок в магазине из МойСклад */
const SegmentDoc = model.define("segment_doc", {
  id: model.id({ prefix: "sdoc" }).primaryKey(),
  key: model.text().unique(),
  data: model.json(),
})

export default SegmentDoc
