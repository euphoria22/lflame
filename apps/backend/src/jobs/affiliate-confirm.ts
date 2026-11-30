import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { confirmDue } from "../lib/affiliate/core"

/** Каждую ночь: начисления партнёрам, у которых заказ получен и прошёл срок возврата, — подтверждаются */
export default async function affiliateConfirm(container: MedusaContainer) {
  await confirmDue(container).catch((e) => container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Партнёрка: ${(e as Error).message}`))
}

export const config = { name: "affiliate-confirm", schedule: "23 2 * * *" }
