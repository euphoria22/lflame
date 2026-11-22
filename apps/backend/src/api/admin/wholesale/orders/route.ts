import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { ws } from "../../../../lib/wholesale/core"

/** Оптовые заявки: ?status= — фильтр. С названием партнёра */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const status = (req.query as { status?: string }).status
  const orders = await ws(req.scope).listWholesaleOrders(status ? { status: status as never } : {}, { take: 500, order: { created_at: "DESC" } })
  const ids = [...new Set(orders.map((o) => o.partner_id))]
  const partners = ids.length ? await ws(req.scope).listWholesalePartners({ id: ids }) : []
  const name = new Map(partners.map((p) => [p.id, { company: p.company, city: p.city }]))
  res.json({ orders: orders.map((o) => ({ ...o, history: undefined, partner: name.get(o.partner_id) ?? null })) })
}
