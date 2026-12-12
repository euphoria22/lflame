import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedPartner } from "../../../../../lib/wholesale/auth"
import { createDropOrder, DropInput, UploadInput } from "../../../../../lib/wholesale/dropship"

/** Новый дроп-заказ. Накладную и чеки об оплате можно приложить сразу (label, receipts[]; receipt — один, по-старому) или позже */
export async function POST(req: AuthenticatedMedusaRequest<DropInput & { label?: UploadInput; receipt?: UploadInput; receipts?: UploadInput[] }>, res: MedusaResponse) {
  const p = await approvedPartner(req)
  const { label, receipt, receipts, ...body } = req.body ?? ({} as DropInput)
  const { order, fileErrors } = await createDropOrder(req.scope, p, body as DropInput, { label, receipt, receipts: Array.isArray(receipts) ? receipts : undefined })
  res.json({ order: { id: order.id, number: order.number }, label_error: fileErrors[0] ?? null })
}
