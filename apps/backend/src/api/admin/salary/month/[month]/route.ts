import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MonthInput } from "../../../../../lib/salary/calc"
import { fail, ownerOnly } from "../../../../../lib/salary/http"
import { assertMonth, ownerReport, saveMonth } from "../../../../../lib/salary/salary"

/** Расчёт месяца для владельца; ?refresh=1 — перечитать продажи из МойСклада */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!(await ownerOnly(req, res))) return
  try {
    assertMonth(req.params.month)
    res.json(await ownerReport(req.scope, req.params.month, req.query.refresh === "1"))
  } catch (e) {
    fail(res, e)
  }
}

/** План, задачи по брендам, разовые выплаты, KPI */
export async function POST(req: MedusaRequest<Partial<MonthInput>>, res: MedusaResponse) {
  if (!(await ownerOnly(req, res))) return
  try {
    await saveMonth(req.scope, req.params.month, req.body ?? {})
    res.json(await ownerReport(req.scope, req.params.month))
  } catch (e) {
    fail(res, e)
  }
}
