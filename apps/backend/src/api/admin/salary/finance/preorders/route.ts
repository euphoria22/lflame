import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { preorderSummary } from "../../../../../lib/salary/finance"
import { fail, ownerOnly } from "../../../../../lib/salary/http"

/** Предзаказы за всё время (по загруженным месяцам) — только владелец */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!(await ownerOnly(req, res))) return
  try {
    res.json(await preorderSummary(req.scope))
  } catch (e) {
    fail(res, e)
  }
}
