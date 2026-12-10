import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { fail, ownerOnly } from "../../../../../../lib/salary/http"
import { assertMonth, closeMonth, ownerReport, reopenMonth } from "../../../../../../lib/salary/salary"

/** { action: "close" } — зафиксировать суммы месяца; { action: "reopen" } — снять фиксацию */
export async function POST(req: MedusaRequest<{ action?: string }>, res: MedusaResponse) {
  const who = await ownerOnly(req, res)
  if (!who) return
  try {
    assertMonth(req.params.month)
    if (req.body?.action === "reopen") await reopenMonth(req.scope, req.params.month)
    else await closeMonth(req.scope, req.params.month, who.user_id)
    res.json(await ownerReport(req.scope, req.params.month))
  } catch (e) {
    fail(res, e)
  }
}
