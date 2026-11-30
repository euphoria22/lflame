import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { setPaid } from "../../../../../../lib/wholesale/orders"

/** Дроп-заказ: оплата получена / отметку снять */
export async function POST(req: MedusaRequest<{ paid?: boolean }>, res: MedusaResponse) {
  res.json(await setPaid(req.scope, (req.params as { id: string }).id, req.body?.paid !== false, "Менеджер"))
}
