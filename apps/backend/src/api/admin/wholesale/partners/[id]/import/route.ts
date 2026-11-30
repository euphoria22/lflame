import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { PartnerRow, ws } from "../../../../../../lib/wholesale/core"
import { importPartnerOrders } from "../../../../../../lib/wholesale/import"

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** Загрузить старые заказы партнёра из МоегоСклада (по его каналу продаж) за период */
export async function POST(req: MedusaRequest<{ from?: string; to?: string; deferred?: boolean; settled?: boolean; refresh?: boolean }>, res: MedusaResponse) {
  const [p] = (await ws(req.scope).listWholesalePartners({ id: (req.params as { id: string }).id })) as unknown as PartnerRow[]
  if (!p) { res.status(404).json({ message: "Партнёр не найден" }); return }
  const b = req.body ?? {}
  if (!DAY.test(b.from ?? "") || !DAY.test(b.to ?? "")) { res.status(400).json({ message: "Укажите период" }); return }
  try {
    res.json(await importPartnerOrders(req.scope, p, { from: b.from!, to: b.to!, deferred: b.deferred === true, settled: b.settled === true, refresh: b.refresh === true }))
  } catch (e) {
    res.status(400).json({ message: (e as Error).message })
  }
}
