import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { ws } from "../../../../lib/wholesale/core"

/** Партнёры и заявки на опт: сначала новые, с числом заказов и суммой */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const partners = await ws(req.scope).listWholesalePartners({}, { take: 2000, order: { created_at: "DESC" } })
  const pg = req.scope.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const stats = new Map(((await pg.raw(
    `select partner_id, count(*)::int as orders, coalesce(sum(total - returned_total) filter (where status in ('paid', 'shipped')), 0)::float as paid
     from wholesale_order where deleted_at is null and status <> 'canceled' group by partner_id`
  )).rows as { partner_id: string; orders: number; paid: number }[]).map((r) => [r.partner_id, r]))
  const order = { pending: 0, approved: 1, blocked: 2, rejected: 3 } as Record<string, number>
  res.json({
    partners: partners
      .map((p) => ({ ...p, orders: stats.get(p.id)?.orders ?? 0, paid_total: stats.get(p.id)?.paid ?? 0 }))
      .sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9)),
  })
}
