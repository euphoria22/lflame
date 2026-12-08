import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { setDropPricing } from "../../../../../../lib/wholesale/orders"

/** Дроп-заказ: цена для покупателя по позициям и процент партнёра вручную */
export async function POST(req: MedusaRequest<{ pct?: number; items?: { id: string; retail: number }[] }>, res: MedusaResponse) {
  res.json(await setDropPricing(req.scope, (req.params as { id: string }).id, "Менеджер", { pct: Number(req.body?.pct), items: req.body?.items ?? [] }))
}
