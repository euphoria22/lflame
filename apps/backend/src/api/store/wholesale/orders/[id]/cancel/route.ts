import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedPartner } from "../../../../../../lib/wholesale/auth"
import { cancelByPartner } from "../../../../../../lib/wholesale/orders"

/** Партнёр отменяет свою заявку, пока её не взяли в работу */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const p = await approvedPartner(req)
  await cancelByPartner(req.scope, p, (req.params as { id: string }).id)
  res.json({ ok: true })
}
