import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { refreshFinance } from "../lib/salary/finance"
import { currentPreorderProducts, notePreorders } from "../lib/salary/preorder-history"
import { addMonths } from "../lib/salary/ms-sales"
import { currentMonth } from "../lib/salary/salary"

/**
 * «Финансы» и «Зарплаты»: продажи и заказы из МС обновляются сами (только чтение МС).
 * Каждый час — текущий и прошлый месяц (идут продажи, возвраты, отгрузки заказов);
 * ночью в 04:17 по Москве — ещё 10 месяцев назад, чтобы свод за год был свежим.
 */
export default async function financeRefreshJob(container: MedusaContainer) {
  const log = container.resolve(ContainerRegistrationKeys.LOGGER)
  const now = currentMonth()
  const night = new Date().getUTCHours() === 1
  const months = Array.from({ length: night ? 12 : 2 }, (_, i) => addMonths(now, -i))
  // Отметки «Предзаказ» запоминаем каждый час, даже если МС недоступен
  await currentPreorderProducts(container).then((ids) => notePreorders(container, now, ids)).catch((e: Error) => log.warn(`Финансы: предзаказы — ${e.message}`))
  await refreshFinance(container, months).catch((e: Error) => log.warn(`Финансы: обновление из МС — ${e.message}`))
}

export const config = {
  name: "finance-refresh",
  schedule: "17 * * * *",
}
