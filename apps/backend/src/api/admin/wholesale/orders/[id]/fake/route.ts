import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { setFake } from "../../../../../../lib/wholesale/orders"

/** Фейк (поддельный чек): отменить заказ / снять отметку */
export async function POST(req: MedusaRequest<{ fake?: boolean }>, res: MedusaResponse) {
  res.json(await setFake(req.scope, (req.params as { id: string }).id, req.body?.fake !== false, "Менеджер"))
}
