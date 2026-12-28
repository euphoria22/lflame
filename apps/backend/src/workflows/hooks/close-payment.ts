import { MathBN } from "@medusajs/framework/utils"
import { refreshPaymentCollectionForCartWorkflow } from "@medusajs/medusa/core-flows"
import { closeCartPayments } from "../../lib/payments/cart-payment"

/**
 * Сумма корзины изменилась, а у покупателя открыта форма оплаты (ТЗ, п. 4.3). Medusa сама удаляет старый платёж,
 * но ошибку при этом только пишет в журнал. Закрываем его до изменения: не получилось — Medusa отменяет и само
 * изменение корзины, и заказ не создастся на одну сумму при оплате другой.
 */
type CartRow = { id: string; raw_total?: unknown; payment_collection?: { raw_amount?: unknown; payment_sessions?: unknown[] | null } | null } | undefined

refreshPaymentCollectionForCartWorkflow.hooks.validate(async ({ cart }, { container }) => {
  const c = cart as CartRow
  if (!c?.payment_collection?.payment_sessions?.length) return
  if (MathBN.eq((c.payment_collection.raw_amount ?? -1) as number, c.raw_total as number)) return
  await closeCartPayments(container, c.id)
})
