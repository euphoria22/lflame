import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { auditLog, LogQuery } from "../../../../lib/access/admin"
import { ownerOnly } from "../../../../lib/salary/http"

/** Журнал действий: ?user=&section=&q=&from=&to=&entity=&offset= — только владелец */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!(await ownerOnly(req, res))) return
  const q = req.query as Record<string, string>
  res.json(await auditLog(req.scope, { user: q.user, section: q.section, q: q.q, from: q.from, to: q.to, entity: q.entity, offset: Number(q.offset) || 0 }))
}
