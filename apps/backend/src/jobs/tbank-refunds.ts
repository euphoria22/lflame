import { MedusaContainer } from "@medusajs/framework/types"
import { scanCabinetRefunds } from "../lib/payments/cabinet-refund"

/** Возвраты, сделанные в кабинете Т-Кассы, — раз в час (ТЗ, п. 4.1). */
export default async function tbankRefundsJob(container: MedusaContainer) {
  await scanCabinetRefunds(container)
}

export const config = {
  name: "tbank-refunds",
  schedule: "23 * * * *",
}
