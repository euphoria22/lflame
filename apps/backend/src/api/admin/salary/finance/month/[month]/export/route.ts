import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { financeCsv, financeReport } from "../../../../../../../lib/salary/finance"
import { fail, ownerOnly } from "../../../../../../../lib/salary/http"

/** Финансы месяца файлом для Excel */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!(await ownerOnly(req, res))) return
  try {
    const csv = financeCsv(await financeReport(req.scope, req.params.month))
    res.setHeader("Content-Type", "text/csv; charset=utf-8")
    res.setHeader("Content-Disposition", `attachment; filename="finansy-${req.params.month}.csv"`)
    res.send(csv)
  } catch (e) {
    fail(res, e)
  }
}
