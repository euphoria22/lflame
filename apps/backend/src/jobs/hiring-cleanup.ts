import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { cleanupRejected } from "../lib/hiring/hiring"

/** Анкеты с отказом удаляем через 180 дней после отказа (ТЗ, п. 6.8) */
export default async function hiringCleanupJob(container: MedusaContainer) {
  const log = container.resolve(ContainerRegistrationKeys.LOGGER)
  const n = await cleanupRejected(container).catch((e: Error) => { log.warn(`Вакансии: очистка — ${e.message}`); return 0 })
  if (n) log.info(`Вакансии: удалено старых анкет с отказом — ${n}`)
}

export const config = { name: "hiring-cleanup", schedule: "47 22 * * *" }
