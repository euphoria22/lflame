import { model } from "@medusajs/framework/utils"

/**
 * Задача сотрудникам для «Главной» (ТЗ, п. 9.2): закончился / снова в наличии (отметки по витринам),
 * повторяющаяся по графику владельца, разовая от владельца. Заказы сайта задачами не хранятся — считаются на лету.
 */
const StaffTask = model.define("staff_task", {
  id: model.id({ prefix: "stask" }).primaryKey(),
  kind: model.enum(["stock_out", "stock_back", "recurring", "manual"]),
  /** Ключ от повторов: rec:<правило>:<дата>, out:<товар>:<время>, manual:<случайный> */
  key: model.text().unique(),
  /** День задачи по Омску, ГГГГ-ММ-ДД */
  date: model.text().index(),
  title: model.text(),
  note: model.text().nullable(),
  /** Человек из «Смен»; пусто — кто на смене */
  assignee: model.text().nullable(),
  /** Отметки внутри задачи: [{ id, label, hint, done_by, done_at }] */
  checks: model.json(),
  data: model.json().nullable(),
  status: model.enum(["open", "done", "canceled"]).default("open"),
  done_by: model.text().nullable(),
  done_at: model.dateTime().nullable(),
  created_by: model.text().nullable(),
})

export default StaffTask
