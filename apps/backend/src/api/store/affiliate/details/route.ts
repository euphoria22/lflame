import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedAffiliate, publicAffiliate } from "../../../../lib/affiliate/auth"
import { af, PartnerRow } from "../../../../lib/affiliate/core"

/** Реквизиты для выплат и телефон */
export async function POST(req: AuthenticatedMedusaRequest<{ payout_details?: string; phone?: string }>, res: MedusaResponse) {
  const p = await approvedAffiliate(req)
  const b = req.body ?? {}
  const upd = await af(req.scope).updateAffiliatePartners({
    id: p.id,
    ...(typeof b.payout_details === "string" ? { payout_details: b.payout_details.trim().slice(0, 1000) || null } : {}),
    ...(typeof b.phone === "string" ? { phone: b.phone.trim().slice(0, 40) || null } : {}),
  })
  res.json({ partner: publicAffiliate(upd as unknown as PartnerRow) })
}
