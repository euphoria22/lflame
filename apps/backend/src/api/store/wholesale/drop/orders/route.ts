import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedPartner } from "../../../../../lib/wholesale/auth"
import { attachLabel, createDropOrder, DropInput } from "../../../../../lib/wholesale/dropship"

/** Новый дроп-заказ. Накладную можно приложить сразу (label) или позже */
export async function POST(req: AuthenticatedMedusaRequest<DropInput & { label?: { data?: string; name?: string } }>, res: MedusaResponse) {
  const p = await approvedPartner(req)
  const { label, ...body } = req.body ?? ({} as DropInput)
  const order = await createDropOrder(req.scope, p, body as DropInput)
  let labelError: string | null = null
  if (label?.data) await attachLabel(req.scope, order.id, label, p.company, p.id).catch((e: Error) => { labelError = e.message })
  res.json({ order: { id: order.id, number: order.number }, label_error: labelError })
}
