import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { checkPreorderDates } from "../lib/catalog/preorder-dates"

/** Раз в день (00:01 по Омску): у каких предзаказов прошла дата поступления — оповещаем и обновляем сайт */
export default async function preorderDates(container: MedusaContainer) {
  await checkPreorderDates(container).catch((e) => container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Предзаказы: ${(e as Error).message}`))
}

export const config = { name: "preorder-dates", schedule: "1 18 * * *" }
