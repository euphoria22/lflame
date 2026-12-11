import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { cleanupAudit } from "../lib/access/admin"

/** Журнал действий хранится 180 дней (ТЗ, п. 9.3): ночью удаляем старые записи */
export default async function auditCleanupJob(container: MedusaContainer) {
  const n = await cleanupAudit(container).catch((e: Error) => {
    container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Журнал действий: очистка — ${e.message}`)
    return 0
  })
  if (n) container.resolve(ContainerRegistrationKeys.LOGGER).info(`Журнал действий: удалено старых записей — ${n}`)
}

export const config = { name: "audit-cleanup", schedule: "33 22 * * *" }
