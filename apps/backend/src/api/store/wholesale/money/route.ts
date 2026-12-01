import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedPartner } from "../../../../lib/wholesale/auth"
import { depositOf, settlement, settlementsOf } from "../../../../lib/wholesale/settlement"

/** Расчёты партнёра: текущий взаиморасчёт по заказам (кто кому и почему), история взаимозачётов, депозит на выкуп */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const p = await approvedPartner(req)
  if (!p.dropship) { res.status(403).json({ message: "Дропшиппинг не подключён" }); return }
  const [current, history, deposit] = await Promise.all([settlement(req.scope, p.id, new Date()), settlementsOf(req.scope, p.id), depositOf(req.scope, p.id)])
  res.json({
    current, deposit, deposit_k: p.deposit_k, sale: p.sale_enabled, deposit_enabled: p.deposit_enabled,
    history: history.map((h) => ({ id: h.id, period_to: h.period_to, site_owed: h.site_owed, commission: h.commission, net: h.net, orders: h.orders, order_ids: h.order_ids, created_at: h.created_at })),
  })
}
