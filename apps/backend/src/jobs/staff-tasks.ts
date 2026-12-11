import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { omskNow } from "../lib/shifts/shifts"
import { trackStock } from "../lib/tasks/stock"
import { materialize } from "../lib/tasks/tasks"

/**
 * «Главная» (ТЗ, п. 9.2): через 7 минут после каждой сверки остатков (она — каждые 10 минут) —
 * задачи «Закончился» / «Снова в наличии» для ВКонтакте, Oskelly и партнёра; заодно повторяющиеся задачи дня.
 */
export default async function staffTasksJob(container: MedusaContainer) {
  const log = container.resolve(ContainerRegistrationKeys.LOGGER)
  await materialize(container, omskNow().date).catch((e: Error) => log.warn(`«Главная»: повторяющиеся задачи — ${e.message}`))
  await trackStock(container).catch((e: Error) => log.warn(`«Главная»: остатки — ${e.message}`))
}

export const config = {
  name: "staff-tasks",
  schedule: "7-59/10 * * * *",
}
