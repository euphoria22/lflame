import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { setDropDelivery } from "../../../../../../lib/wholesale/orders"

/** Дроп-заказ: своя служба доставки (Почта России и т. п.) и цена доставки вручную */
export async function POST(req: MedusaRequest<{ carrier?: string | null; cost?: number }>, res: MedusaResponse) {
  res.json(await setDropDelivery(req.scope, (req.params as { id: string }).id, "Менеджер", { carrier: req.body?.carrier ?? null, cost: Number(req.body?.cost) }))
}
