import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { financeSummary, summaryCsv } from "../../../../../lib/salary/finance"
import { fail, ownerOnly } from "../../../../../lib/salary/http"

/** Свод за 12 месяцев; ?format=csv — файлом для Excel */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!(await ownerOnly(req, res))) return
  try {
    const rows = await financeSummary(req.scope)
    if (req.query.format === "csv") {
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
