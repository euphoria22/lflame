import { model } from "@medusajs/framework/utils"

/**
 * Версия текстов товара (ТЗ, п. 9.12). Пишет триггер базы (sql.ts) — в одной операции с самой правкой. Срока удаления нет.
 * before / after — все четыре поля; ключа нет — поля у товара не было, null — было пустым: откат возвращает ровно то, что было.
 */
const ProductTextVersion = model.define("product_text_version", {
  id: model.id({ prefix: "ptv" }).primaryKey(),
  product_id: model.text().index(),
  /** null — первая запись о товаре (снимок или создание) */
  before: model.json().nullable(),
  after: model.json(),
  /** Какие поля изменились */
  fields: model.array(),
  /** snapshot, created, card, bulk, batch, publish, rollback, check, other */
  source: model.text(),
  actor_id: model.text().nullable(),
  actor_name: model.text().nullable(),
  batch_id: model.text().index().nullable(),
  /** Откат: какую версию отменили или вернули */
  restored_from: model.text().nullable(),
})

export default ProductTextVersion
