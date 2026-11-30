import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { setRefunded } from "../../../../../../lib/wholesale/orders"

/** Деньги за возврат партнёру вернули / отметку снять */
export async function POST(req: MedusaRequest<{ done?: boolean }>, res: MedusaResponse) {
  res.json(await setRefunded(req.scope, (req.params as { id: string }).id, req.body?.done !== false, "Менеджер"))
}
