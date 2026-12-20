import { model } from "@medusajs/framework/utils"

/**
 * Отклик на вакансию с сайта (ТЗ, п. 6.8): анкета кандидата.
 * status: new → contacted → interview → hired / rejected. Отказы удаляются через 180 дней после отказа (152-ФЗ).
 */
const JobApplication = model.define("job_application", {
  id: model.id({ prefix: "japp" }).primaryKey(),
  vacancy: model.text().index(),
  name: model.text(),
  age: model.number(),
  phone: model.text(),
  telegram: model.text(),
  answers: model.json(),
  /** Имя файла резюме, если приложено (сам файл — job_resume) */
  resume_name: model.text().nullable(),
  status: model.text().default("new").index(),
  status_at: model.dateTime().nullable(),
  note: model.text().nullable(),
  handled_by: model.text().nullable(),
})

export default JobApplication
