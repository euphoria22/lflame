import { MedusaContainer } from "@medusajs/framework/types"
import { pullActiveOrders } from "../lib/wholesale/moysklad"

/** Оптовые заявки в работе: раз в 5 минут забираем правки из МоегоСклада (если вебхук не дошёл) */
export default async function wholesaleMsSync(container: MedusaContainer) {
  await pullActiveOrders(container)
}

export const config = {
  name: "wholesale-ms-sync",
  schedule: "*/5 * * * *",
}
