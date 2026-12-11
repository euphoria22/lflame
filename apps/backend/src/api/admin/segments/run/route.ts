import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { cleanFilters, runSegment, segmentCsv } from "../../../../lib/segments/segments"

/** Кто попадает в сегмент: POST { filters } → { count, rows… }; ?format=csv — выгрузка для сервиса рассылок */
export async function POST(req: MedusaRequest<{ filters?: unknown }>, res: MedusaResponse) {
  const r = await runSegment(req.scope, cleanFilters(req.body?.filters))
  if ((req.query as Record<string, string>).format === "csv") {
    res.setHeader("Content-Type", "text/csv; charset=utf-8")
    res.setHeader("Content-Disposition", `attachment; filename="segment.csv"`)
    res.send(segmentCsv(r.all))
    return
  }
  const { all: _all, ...rest } = r
  res.json(rest)
}
