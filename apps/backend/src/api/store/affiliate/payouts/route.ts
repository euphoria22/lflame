import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedAffiliate } from "../../../../lib/affiliate/auth"
import { af, requestPayout } from "../../../../lib/affiliate/core"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const p = await approvedAffiliate(req)
  res.json({ payouts: await af(req.scope).listAffiliatePayouts({ partner_id: p.id }, { take: 200, order: { created_at: "DESC" } }) })
}

/** Запросить выплату всего подтверждённого */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const p = await approvedAffiliate(req)
  res.json({ payout: await requestPayout(req.scope, p) })
}
