import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { cartPaymentState, closeCartPayments } from "../../../../../lib/payments/cart-payment"

/** Что с прошлым платежом корзины — перед новой попыткой оплаты. Платёжная система не ответила — 503. */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  try {
    res.json({ state: await cartPaymentState(req.scope, req.params.id) })
  } catch (e) {
    res.status(503).json({ message: (e as Error).message })
  }
}

/** Закрыть прошлый платёж — до того, как менять данные корзины (ТЗ, п. 4.3). Не подтверждено — ошибка «Прошлая оплата: …». */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  await closeCartPayments(req.scope, req.params.id)
  res.json({ state: "none" })
}
