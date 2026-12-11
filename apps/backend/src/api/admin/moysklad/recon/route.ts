import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Period, reconcile } from "../../../../lib/moysklad/recon"

/**
 * Сверка МойСклад (ТЗ, п. 9.11): ?period=month|quarter|year|all&at=2026-12|2026-Q4|2026, fresh=1 — заново из МС.
 * summary=1 — только счётчики (для «Главной»).
 */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const kind = String(req.query.period ?? "month")
  const period: Period = { kind: (["month", "quarter", "year", "all"].includes(kind) ? kind : "month") as Period["kind"], at: String(req.query.at ?? "").slice(0, 10) }
  try {
    const r = await reconcile(req.scope, period, req.query.fresh === "1")
    if (req.query.summary === "1") {
      res.json({ ...r, groups: r.groups.filter((g) => g.count).map(({ items: _items, ...g }) => g) })
      return
    }
    res.json(r)
  } catch (e) {
    res.status(502).json({ message: (e as Error).message })
  }
}
