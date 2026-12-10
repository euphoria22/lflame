import { model } from "@medusajs/framework/utils"

/**
 * Данные раздела «Зарплаты» (ТЗ, п. 9.1): одна запись на ключ.
 * settings — настройки; month:ГГГГ-ММ — план, задачи, разовые выплаты, KPI и закрытие месяца;
 * sales:ГГГГ-ММ — продажи из МоегоСклада за месяц (кэш).
 * Отдельная таблица, а не metadata магазина: metadata видна любому сотруднику с доступом к админке.
 */
const SalaryDoc = model.define("salary_doc", {
  id: model.id({ prefix: "sal" }).primaryKey(),
  key: model.text().unique(),
  data: model.json(),
})

export default SalaryDoc
