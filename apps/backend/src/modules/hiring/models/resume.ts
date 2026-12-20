import { model } from "@medusajs/framework/utils"

/**
 * Файл резюме к отклику (ТЗ, п. 6.8). Хранится в базе, а не в общем хранилище файлов:
 * это личные данные, отдаём только сотруднику с доступом к «Вакансиям». data — содержимое в base64.
 */
const JobResume = model.define("job_resume", {
  id: model.id({ prefix: "jres" }).primaryKey(),
  application_id: model.text().index(),
  name: model.text(),
  mime: model.text(),
  size: model.number(),
  data: model.text(),
})

export default JobResume
