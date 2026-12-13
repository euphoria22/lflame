import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { nameOf } from "../../../../../../lib/access/guard"
import { type Recipient, setDropRecipient } from "../../../../../../lib/wholesale/dropship"

/** Дроп-заказ: сменить получателя или адрес (пока заказ не передан в доставку) */
export async function POST(req: AuthenticatedMedusaRequest<Partial<Recipient>>, res: MedusaResponse) {
  const who = await nameOf(req.scope, req.auth_context.actor_id).catch(() => "Менеджер")
  res.json(await setDropRecipient(req.scope, (req.params as { id: string }).id, who || "Менеджер", req.body ?? {}))
}
