import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { cartPaymentState } from "../../../../../lib/payments/cart-payment"

/** Что с прошлым платежом корзины — перед новой попыткой оплаты. Платёжная система не ответила — 503. */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  try {
    res.json({ state: await cartPaymentState(req.scope, req.params.id) })
  } catch (e) {
    res.status(503).json({ message: (e as Error).message })
  }
}
