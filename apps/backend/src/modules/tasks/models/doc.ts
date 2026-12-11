import { model } from "@medusajs/framework/utils"

/** Настройки «Главной» и служебные данные: settings — витрины, повторяющиеся задачи, объявление; notes — заметки смене; stock — снимок остатков */
const TasksDoc = model.define("tasks_doc", {
  id: model.id({ prefix: "tdoc" }).primaryKey(),
  key: model.text().unique(),
  data: model.json(),
})

export default TasksDoc
