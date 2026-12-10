import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { FinanceSettings, saveFinanceSettings } from "../../../../../lib/salary/finance"
import { fail, ownerOnly } from "../../../../../lib/salary/http"

/** Статьи расходов и постоянные расходы */
export async function POST(req: MedusaRequest<Partial<FinanceSettings>>, res: MedusaResponse) {
  if (!(await ownerOnly(req, res))) return
  try {
    res.json(await saveFinanceSettings(req.scope, req.body ?? {}))
  } catch (e) {
    fail(res, e)
  }
}
