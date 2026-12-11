import { model } from "@medusajs/framework/utils"

/** Настройки прав (ТЗ, п. 9.3): roles — роли и доступ к разделам, у кого какая роль */
const AccessDoc = model.define("access_doc", {
  id: model.id({ prefix: "adoc" }).primaryKey(),
  key: model.text().unique(),
  data: model.json(),
})

export default AccessDoc
