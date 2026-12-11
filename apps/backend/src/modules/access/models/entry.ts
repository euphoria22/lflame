import { model } from "@medusajs/framework/utils"

/** Журнал действий в админке (ТЗ, п. 9.3): кто, когда и что изменил. Хранится 180 дней */
const AuditEntry = model.define("audit_entry", {
  id: model.id({ prefix: "aud" }).primaryKey(),
  user_id: model.text().index(),
  user_name: model.text(),
  method: model.text(),
  path: model.text(),
  /** Раздел прав (orders, products…), пусто — прочее */
  section: model.text().index().nullable(),
  /** Человеческое описание: «Заказ: создано отправление» */
  action: model.text(),
  /** id сущности из адреса (заказ, товар, клиент) — для ссылки */
  entity_id: model.text().index().nullable(),
  status: model.number(),
  /** Тело запроса без паролей и ключей, до 4 КБ */
  body: model.json().nullable(),
})

export default AuditEntry
