import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { fail, ownerOnly } from "../../../../../../lib/salary/http"
import { assertMonth, ownerReport, toCsv } from "../../../../../../lib/salary/salary"

/** Расчёт месяца файлом для Excel */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!(await ownerOnly(req, res))) return
  try {
    assertMonth(req.params.month)
    const csv = toCsv(await ownerReport(req.scope, req.params.month))
    res.setHeader("Content-Type", "text/csv; charset=utf-8")
    res.setHeader("Content-Disposition", `attachment; filename="zarplaty-${req.params.month}.csv"`)
    res.send(csv)
  } catch (e) {
    fail(res, e)
  }
}
