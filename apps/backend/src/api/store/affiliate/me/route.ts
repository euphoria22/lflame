import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { customerEmail, publicAffiliate } from "../../../../lib/affiliate/auth"
import { getSettings, partnerByEmail } from "../../../../lib/affiliate/core"

/** Кто вошёл: партнёр программы (и статус заявки) или ещё нет; условия программы */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const email = await customerEmail(req)
  const [p, s] = await Promise.all([partnerByEmail(req.scope, email), getSettings(req.scope)])
  res.json({ email, partner: p ? publicAffiliate(p) : null, terms: { rate: s.rate, outlet_rate: s.outlet_rate, promo_pct: s.promo_pct, cookie_days: s.cookie_days, hold_days: s.hold_days, tier_threshold: s.tier_threshold, tier_rate: s.tier_rate, min_payout: s.min_payout } })
}
