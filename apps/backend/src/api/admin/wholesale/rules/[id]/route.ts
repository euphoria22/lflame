import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { ws } from "../../../../../lib/wholesale/core"

export async function DELETE(req: MedusaRequest, res: MedusaResponse) {
  await ws(req.scope).deleteWholesalePriceRules((req.params as { id: string }).id)
  res.json({ ok: true })
}
