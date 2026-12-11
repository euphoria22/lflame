import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { nightlySegments } from "../lib/segments/segments"

/** Ночью: состав покупок в магазине из МойСклад и группы клиентов по сегментам (ТЗ, п. 9.6) */
export default async function segmentsNightly(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const r = await nightlySegments(container)
    logger.info(`Сегменты: чеков ${r.docs} (+${r.added}), групп обновлено ${r.groups}`)
  } catch (e) {
    logger.warn(`Сегменты: ${(e as Error).message}`)
  }
}

export const config = { name: "segments-nightly", schedule: "47 21 * * *" }
