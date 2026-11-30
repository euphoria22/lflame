import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { setNoCommission } from "../../../../../../lib/wholesale/orders"

/** Дроп-заказ: с комиссией партнёру или без (тогда он должен полную цену) */
export async function POST(req: MedusaRequest<{ no_commission?: boolean }>, res: MedusaResponse) {
  res.json(await setNoCommission(req.scope, (req.params as { id: string }).id, req.body?.no_commission === true, "Менеджер"))
}
