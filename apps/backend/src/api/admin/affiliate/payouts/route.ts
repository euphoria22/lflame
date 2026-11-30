import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { af } from "../../../../lib/affiliate/core"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const rows = await af(req.scope).listAffiliatePayouts({}, { take: 1000, order: { created_at: "DESC" } })
  const ids = [...new Set(rows.map((r) => r.partner_id))]
  const names = new Map(ids.length ? (await af(req.scope).listAffiliatePartners({ id: ids })).map((p) => [p.id, p.name]) : [])
  res.json({ payouts: rows.map((r) => ({ ...r, partner_name: names.get(r.partner_id) ?? "" })) })
}
