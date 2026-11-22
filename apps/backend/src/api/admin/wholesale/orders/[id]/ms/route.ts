import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { pullOrderFromMs, pushOrderToMs } from "../../../../../../lib/wholesale/moysklad"
import { orderWithItems } from "../../../../../../lib/wholesale/orders"

/** МойСклад вручную: action=push — отправить заявку ещё раз, pull — забрать правки из МС */
export async function POST(req: MedusaRequest<{ action: "push" | "pull" }>, res: MedusaResponse) {
  const id = (req.params as { id: string }).id
  if (req.body?.action === "pull") await pullOrderFromMs(req.scope, id)
  else await pushOrderToMs(req.scope, id)
  res.json(await orderWithItems(req.scope, id))
}
