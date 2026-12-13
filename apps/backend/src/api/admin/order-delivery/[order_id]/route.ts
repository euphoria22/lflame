import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { nameOf } from "../../../../lib/access/guard"
import { changeOrderDelivery, type DeliveryInput, orderDelivery } from "../../../../lib/delivery/change"

/** Блок «Доставка» в заказе сайта: текущий способ, комментарий покупателя, доступные способы */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await orderDelivery(req.scope, (req.params as { order_id: string }).order_id))
}

/** Сменить способ доставки: пункт СДЭК, город, курьер, Почта, самовывоз (пока нет отправления) */
export async function POST(req: AuthenticatedMedusaRequest<DeliveryInput>, res: MedusaResponse) {
  const who = await nameOf(req.scope, req.auth_context.actor_id).catch(() => "Менеджер")
  res.json(await changeOrderDelivery(req.scope, (req.params as { order_id: string }).order_id, req.body ?? ({} as DeliveryInput), who || "Менеджер"))
}
