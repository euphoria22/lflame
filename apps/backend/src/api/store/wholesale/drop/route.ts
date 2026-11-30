import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedPartner } from "../../../../lib/wholesale/auth"
import { dropDebt } from "../../../../lib/wholesale/dropship"

/** Дропшиппинг партнёра: условия, долг, есть ли ссылка на фид */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const p = await approvedPartner(req)
  if (!p.dropship) { res.status(403).json({ message: "Дропшиппинг не подключён" }); return }
  res.json({
    terms: { payment: p.drop_payment, days: p.drop_days, limit: p.drop_limit, cdek: p.drop_cdek },
    debt: await dropDebt(req.scope, p.id),
    feed_token: p.feed_token,
  })
}
