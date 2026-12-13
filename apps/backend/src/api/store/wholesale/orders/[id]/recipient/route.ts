import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedPartner } from "../../../../../../lib/wholesale/auth"
import { type Recipient, setDropRecipient } from "../../../../../../lib/wholesale/dropship"

/** Партнёр меняет получателя или адрес своего дроп-заказа, пока он не передан в доставку */
export async function POST(req: AuthenticatedMedusaRequest<Partial<Recipient>>, res: MedusaResponse) {
  const p = await approvedPartner(req)
  const d = await setDropRecipient(req.scope, (req.params as { id: string }).id, p.company, req.body ?? {}, p)
  res.json({ ok: true, recipient: d?.order.recipient ?? null, delivery_cost: d?.order.delivery_cost ?? 0 })
}
