import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { af } from "../../../../lib/affiliate/core"

/** Начисления: ?status=, ?partner_id= */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const q = req.query as { status?: string; partner_id?: string }
  const filter: Record<string, unknown> = {}
  if (q.status) filter.status = q.status
  if (q.partner_id) filter.partner_id = q.partner_id
  const rows = await af(req.scope).listAffiliateCommissions(filter as never, { take: 1000, order: { created_at: "DESC" } })
  const ids = [...new Set(rows.map((r) => r.partner_id))]
  const names = new Map(ids.length ? (await af(req.scope).listAffiliatePartners({ id: ids })).map((p) => [p.id, p.name]) : [])
  res.json({ commissions: rows.map((r) => ({ ...r, partner_name: names.get(r.partner_id) ?? "" })) })
}
