import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { setTrack } from "../../../../../../lib/wholesale/orders"

/** Дроп-заказ: трек-номер вручную */
export async function POST(req: MedusaRequest<{ track?: string | null }>, res: MedusaResponse) {
  res.json(await setTrack(req.scope, (req.params as { id: string }).id, req.body?.track ?? null, "Менеджер"))
}
