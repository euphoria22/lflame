import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedPartner } from "../../../../../lib/wholesale/auth"
import { createDropOrder, DropInput, UploadInput } from "../../../../../lib/wholesale/dropship"

/** Новый дроп-заказ. Накладную и чек об оплате можно приложить сразу (label, receipt) или позже */
export async function POST(req: AuthenticatedMedusaRequest<DropInput & { label?: UploadInput; receipt?: UploadInput }>, res: MedusaResponse) {
  const p = await approvedPartner(req)
  const { label, receipt, ...body } = req.body ?? ({} as DropInput)
  const { order, fileErrors } = await createDropOrder(req.scope, p, body as DropInput, { label, receipt })
  res.json({ order: { id: order.id, number: order.number }, label_error: fileErrors[0] ?? null })
}
