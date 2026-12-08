import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { ourRetail, setDropPricing } from "../../../../../../lib/wholesale/orders"

/** Наша текущая розница по позициям — для режима «скидка от нашей розницы» */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.json({ base: await ourRetail(req.scope, (req.params as { id: string }).id) })
}

/** Дроп-заказ: цена для покупателя по позициям и процент партнёра вручную (комиссия от цены продажи или скидка от нашей розницы) */
export async function POST(req: MedusaRequest<{ pct?: number; mode?: "commission" | "discount"; items?: { id: string; retail: number; base?: number }[] }>, res: MedusaResponse) {
  res.json(await setDropPricing(req.scope, (req.params as { id: string }).id, "Менеджер", { pct: Number(req.body?.pct), mode: req.body?.mode, items: req.body?.items ?? [] }))
}
