import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { af } from "../../../../lib/affiliate/core"

/** Партнёры программы: заявки сначала; переходы и продажи за 30 дней, начислено всего */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const rows = await af(req.scope).listAffiliatePartners({}, { take: 2000, order: { created_at: "DESC" } })
  const pg = req.scope.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const clicks = new Map(((await pg.raw(`select partner_id, sum(clicks)::int as n from affiliate_click where deleted_at is null and day >= to_char(now() - interval '30 days', 'YYYY-MM-DD') group by partner_id`)).rows as { partner_id: string; n: number }[]).map((r) => [r.partner_id, r.n]))
  const comm = new Map(((await pg.raw(
    `select partner_id, count(*) filter (where created_at > now() - interval '30 days' and status <> 'canceled')::int as orders,
            coalesce(sum(goods + outlet_goods) filter (where created_at > now() - interval '30 days' and status <> 'canceled'), 0)::float as sales,
            coalesce(sum(amount) filter (where status <> 'canceled'), 0)::float as earned,
            coalesce(sum(amount) filter (where status = 'confirmed'), 0)::float as to_pay
     from affiliate_commission where deleted_at is null group by partner_id`,
  )).rows as { partner_id: string; orders: number; sales: number; earned: number; to_pay: number }[]).map((r) => [r.partner_id, r]))
  const order = { pending: 0, approved: 1, blocked: 2, rejected: 3 } as Record<string, number>
  res.json({
    partners: rows
      .map((p) => ({ ...p, clicks30: clicks.get(p.id) ?? 0, orders30: comm.get(p.id)?.orders ?? 0, sales30: comm.get(p.id)?.sales ?? 0, earned: comm.get(p.id)?.earned ?? 0, to_pay: comm.get(p.id)?.to_pay ?? 0 }))
      .sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9)),
  })
}
