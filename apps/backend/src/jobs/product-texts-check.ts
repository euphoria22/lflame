import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { reconcile } from "../lib/product-texts/check"

/** Ночная сверка истории текстов (ТЗ, п. 9.12): контроль. Товары не меняет, уведомлений не шлёт — только журнал сервера */
export default async function productTextsCheck(container: MedusaContainer) {
  const log = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const r = await reconcile(container)
    if (!r.trigger) log.error("История текстов: запись отключена — партии не публикуются, правки не сохраняются")
    if (r.missed.length) log.warn(`История текстов: ${r.missed.length} правок прошли мимо истории, дописаны — ${r.missed.slice(0, 20).join(", ")}`)
  } catch (e) {
    log.error(`История текстов: сверка не выполнена — ${(e as Error).message}`)
  }
}

export const config = { name: "product-texts-check", schedule: "17 22 * * *" }
