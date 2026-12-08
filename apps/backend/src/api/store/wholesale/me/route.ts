import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { customerEmail } from "../../../../lib/wholesale/auth"
import { getConfig, partnerByEmail, publicPartner } from "../../../../lib/wholesale/core"
import { termsFor } from "../../../../lib/wholesale/terms"

/** Кто вошёл: партнёр (и статус заявки) или ещё нет */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const email = await customerEmail(req)
  const [p, cfg] = await Promise.all([partnerByEmail(req.scope, email), getConfig(req.scope)])
  const terms = p ? await termsFor(req.scope, p) : { rules: [] }
  res.json({ email, partner: p ? publicPartner(p, email) : null, config: { transfer_pct: cfg.transfer_pct, min_order: cfg.min_order, brand_terms: terms.rules } })
}
