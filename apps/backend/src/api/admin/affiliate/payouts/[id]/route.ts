import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { af, markPayoutPaid } from "../../../../../lib/affiliate/core"

/** Выплату провели (paid) или отклонили (cancel) */
export async function POST(req: MedusaRequest<{ action?: "paid" | "cancel"; note?: string }>, res: MedusaResponse) {
  const id = (req.params as { id: string }).id
  if (req.body?.action === "cancel") await af(req.scope).updateAffiliatePayouts({ id, status: "canceled", note: req.body?.note ?? null })
  else await markPayoutPaid(req.scope, id, req.body?.note)
  res.json({ ok: true })
}
