import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { financeSummary, financeYear, summaryCsv, yearCsv } from "../../../../../lib/salary/finance"
import { fail, ownerOnly } from "../../../../../lib/salary/http"

/** Свод: ?year=2026 — календарный год с кварталами, без year — последние 12 месяцев; ?format=csv — файлом для Excel */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!(await ownerOnly(req, res))) return
  try {
    const csv = req.query.format === "csv"
    if (req.query.year) {
      const y = await financeYear(req.scope, Number(req.query.year))
      if (!csv) return void res.json(y)
      res.setHeader("Content-Type", "text/csv; charset=utf-8")
      res.setHeader("Content-Disposition", `attachment; filename="finansy-${y.year}.csv"`)
      res.send(yearCsv(y))
      return
    }
    const rows = await financeSummary(req.scope)
    if (csv) {
      res.setHeader("Content-Type", "text/csv; charset=utf-8")
      res.setHeader("Content-Disposition", `attachment; filename="finansy-po-mesyacam.csv"`)
      res.send(summaryCsv(rows))
      return
    }
    res.json({ rows })
  } catch (e) {
    fail(res, e)
  }
}
