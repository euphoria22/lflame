import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { expireNew } from "../lib/catalog/new-flag"

/** Раз в день (09:07 по Омску): снимаем «Новинку», которой больше 45 дней, и оповещаем админку */
export default async function newExpire(container: MedusaContainer) {
  await expireNew(container).catch((e) => container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Новинки: ${(e as Error).message}`))
}

export const config = { name: "new-expire", schedule: "7 3 * * *" }
