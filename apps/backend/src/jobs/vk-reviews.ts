import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { syncReviews } from "../lib/vk/reviews"

/** Каждые 6 часов: свежие отзывы из обсуждения ВКонтакте для страницы «О магазине» */
export default async function vkReviews(container: MedusaContainer) {
  await syncReviews(container).catch((e) => container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Отзывы ВКонтакте: ${(e as Error).message}`))
}

export const config = {
  name: "vk-reviews",
  schedule: "41 */6 * * *",
}
