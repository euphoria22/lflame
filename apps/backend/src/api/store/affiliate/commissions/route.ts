import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedAffiliate } from "../../../../lib/affiliate/auth"
import { af } from "../../../../lib/affiliate/core"

/** Заказы партнёра: без данных покупателя — номер, дата, сумма, начисление, статус */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const p = await approvedAffiliate(req)
  const rows = await af(req.scope).listAffiliateCommissions({ partner_id: p.id }, { take: 500, order: { created_at: "DESC" } })
  res.json({
    commissions: rows.map((m) => ({
      id: m.id, order_number: m.order_number, created_at: m.created_at, source: m.source, sub: m.sub, goods: m.goods, outlet_goods: m.outlet_goods,
      rate: m.rate, outlet_rate: m.outlet_rate, amount: m.amount, status: m.status, delivered_at: m.delivered_at, confirmed_at: m.confirmed_at, note: m.note,
    })),
  })
}
