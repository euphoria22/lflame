import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { summary } from "../../../../lib/affiliate/core"

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** Сводка программы (или партнёра: ?partner_id=) за период */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const q = req.query as { from?: string; to?: string; partner_id?: string }
  res.json(await summary(req.scope, q.partner_id || null, DAY.test(q.from ?? "") ? q.from : undefined, DAY.test(q.to ?? "") ? q.to : undefined))
}
