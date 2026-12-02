import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedPartner } from "../../../../lib/wholesale/auth"
import { feedToken } from "../../../../lib/wholesale/dropship"

/** Ссылка на свой прайс (страница и Excel) — секрет тот же, что у фида */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const p = await approvedPartner(req)
  res.json({ token: await feedToken(req.scope, p) })
}
