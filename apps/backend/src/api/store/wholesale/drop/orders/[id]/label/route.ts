import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedPartner } from "../../../../../../../lib/wholesale/auth"
import { attachFile } from "../../../../../../../lib/wholesale/dropship"

/** Приложить или заменить накладную к своему дроп-заказу (уходит и в Telegram) */
export async function POST(req: AuthenticatedMedusaRequest<{ data?: string; name?: string }>, res: MedusaResponse) {
  const p = await approvedPartner(req)
  await attachFile(req.scope, (req.params as { id: string }).id, req.body ?? {}, p.company, { kind: "label", partnerId: p.id, notify: true })
  res.json({ ok: true })
}
