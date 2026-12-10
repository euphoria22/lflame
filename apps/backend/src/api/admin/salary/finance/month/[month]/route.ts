import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { financeReport, MonthExpenses, saveMonthExpenses } from "../../../../../../lib/salary/finance"
import { fail, ownerOnly } from "../../../../../../lib/salary/http"

/** Финансы месяца — только владелец; ?refresh=1 — перечитать продажи из МС */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!(await ownerOnly(req, res))) return
  try {
    res.json(await financeReport(req.scope, req.params.month, req.query.refresh === "1"))
  } catch (e) {
    fail(res, e)
  }
}

/** Разовые расходы месяца и отключённые в этом месяце постоянные */
export async function POST(req: MedusaRequest<Partial<MonthExpenses>>, res: MedusaResponse) {
  if (!(await ownerOnly(req, res))) return
  try {
    await saveMonthExpenses(req.scope, req.params.month, req.body ?? {})
    res.json(await financeReport(req.scope, req.params.month))
  } catch (e) {
    fail(res, e)
  }
}
