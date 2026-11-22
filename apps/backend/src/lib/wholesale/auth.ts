import { AuthenticatedMedusaRequest } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"

import { partnerByEmail, PartnerRow } from "./core"

/** Почта вошедшего покупателя (вход по коду) */
export async function customerEmail(req: AuthenticatedMedusaRequest): Promise<string> {
  const customer = await req.scope.resolve(Modules.CUSTOMER).retrieveCustomer(req.auth_context.actor_id)
  return (customer.email ?? "").toLowerCase()
}

/** Одобренный партнёр, иначе ошибка 403 */
export async function approvedPartner(req: AuthenticatedMedusaRequest): Promise<PartnerRow> {
  const p = await partnerByEmail(req.scope, await customerEmail(req))
  if (!p || p.status !== "approved") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Оптовый раздел доступен после одобрения заявки")
  return p
}
