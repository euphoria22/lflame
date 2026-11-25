import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { loadReviews, syncReviews } from "../../../lib/vk/reviews"

let firstSync: Promise<unknown> | null = null

/** Отзывы покупателей из ВКонтакте для страницы «О магазине» */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  let data = await loadReviews(req.scope)
  // Ещё ни разу не забирали (сразу после обновления сайта) — забираем сейчас, не дожидаясь расписания
  if (!data.at) {
    firstSync ??= syncReviews(req.scope).catch((e) => req.scope.resolve(ContainerRegistrationKeys.LOGGER).warn(`Отзывы ВКонтакте: ${(e as Error).message}`))
    await firstSync
    data = await loadReviews(req.scope)
  }
  res.json({ total: data.total, items: data.items.slice(0, 12), url: data.url })
}
