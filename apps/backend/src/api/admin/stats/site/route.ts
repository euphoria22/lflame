import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { parsePeriod } from "../../../../lib/stats/period"
import { siteReport } from "../../../../lib/site-stats/report"

/** Посещаемость и конверсия за период: ?from=ГГГГ-ММ-ДД&to=ГГГГ-ММ-ДД (по Москве). */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const p = parsePeriod(req.query as { from?: string; to?: string })
  if (typeof p === "string") { res.status(400).json({ message: p }); return }
  res.json(await siteReport(req.scope, p.from, p.to))
}
