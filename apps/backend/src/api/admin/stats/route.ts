import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { orderStats } from "../../../lib/stats/order-stats"
import { parsePeriod } from "../../../lib/stats/period"

/** Статистика заказов за период: ?from=ГГГГ-ММ-ДД&to=ГГГГ-ММ-ДД (обе даты включительно, по Москве). */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const p = parsePeriod(req.query as { from?: string; to?: string })
  if (typeof p === "string") { res.status(400).json({ message: p }); return }
  res.json(await orderStats(req.scope, p.from, p.to))
}
