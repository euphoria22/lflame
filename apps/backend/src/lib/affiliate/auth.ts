import { AuthenticatedMedusaRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { customerEmail } from "../wholesale/auth"
import { partnerByEmail, PartnerRow } from "./core"

export { customerEmail }

/** Одобренный партнёр программы, иначе 403 */
export async function approvedAffiliate(req: AuthenticatedMedusaRequest): Promise<PartnerRow> {
  const p = await partnerByEmail(req.scope, await customerEmail(req))
  if (!p || p.status !== "approved") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Кабинет откроется после одобрения заявки")
  return p
}

/** Партнёр — только то, что можно показать ему самому */
export const publicAffiliate = (p: PartnerRow) => ({
  name: p.name, email: p.email, phone: p.phone, status: p.status, code: p.code, promo_code: p.promo_code,
  rate: p.rate, outlet_rate: p.outlet_rate, payout_details: p.payout_details,
})
