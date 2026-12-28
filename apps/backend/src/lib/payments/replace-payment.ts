import { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"

/**
 * Новый платёж корзины (POST /store/payment-collections/:id/payment-sessions) — только после того, как закрыты прежние
 * (ТЗ, п. 4.3). Medusa удаляет их сама, но ошибку удаления лишь пишет в журнал и всё равно создаёт новый платёж.
 * Здесь та же операция Medusa до создания: провайдер не подтвердил отмену — запрос останавливается.
 */
export async function replacePayment(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  try {
    const payment = req.scope.resolve(Modules.PAYMENT)
    const sessions = await payment.listPaymentSessions({ payment_collection_id: req.params.id }, { select: ["id", "status"] })
    // Оплаченные по данным Medusa сессии она проверяет сама и заменить не даёт
    for (const s of sessions) if (!["authorized", "captured"].includes(s.status)) await payment.deletePaymentSession(s.id)
    next()
  } catch (e) {
    next(e)
  }
}
