import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedPartner } from "../../../../../../../lib/wholesale/auth"
import { attachLabel } from "../../../../../../../lib/wholesale/dropship"

/** Приложить или заменить накладную к своему дроп-заказу */
export async function POST(req: AuthenticatedMedusaRequest<{ data?: string; name?: string }>, res: MedusaResponse) {
  const p = await approvedPartner(req)
  await attachLabel(req.scope, (req.params as { id: string }).id, req.body ?? {}, p.company, p.id)
  res.json({ ok: true })
}
