import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { saveManualCosts } from "../../../../../lib/salary/finance"
import { fail, ownerOnly } from "../../../../../lib/salary/http"

/** Себестоимость за штуку товарам, у которых её нет в МС (только в «Финансах», в МС не пишется) */
export async function POST(req: MedusaRequest<{ costs?: Record<string, unknown> }>, res: MedusaResponse) {
  if (!(await ownerOnly(req, res))) return
  try {
    res.json({ costs: await saveManualCosts(req.scope, req.body?.costs ?? {}) })
  } catch (e) {
    fail(res, e)
  }
}
