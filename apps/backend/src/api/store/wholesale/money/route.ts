import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { showDeposit } from "../../../../lib/wholesale/core"
import { approvedPartner } from "../../../../lib/wholesale/auth"
import { depositOf, saleMonth, settlement, settlementsOf } from "../../../../lib/wholesale/settlement"

/** Расчёты партнёра: текущий взаиморасчёт по заказам (кто кому и почему), история взаимозачётов, депозит на выкуп */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const p = await approvedPartner(req)
  if (!p.dropship) { res.status(403).json({ message: "Дропшиппинг не подключён" }); return }
  const [current, history, deposit] = await Promise.all([settlement(req.scope, p.id, new Date()), settlementsOf(req.scope, p.id), depositOf(req.scope, p.id)])
  // План распродажи за месяц: сколько продано и какой множитель сейчас
  const plan = p.deposit_enabled && p.deposit_k_high && p.deposit_high_from
    ? await saleMonth(req.scope, p.id).then((m) => ({ total: m.total, from: p.deposit_high_from!, k: m.total >= p.deposit_high_from! ? p.deposit_k_high! : p.deposit_k, k_high: p.deposit_k_high! }))
    : null
  res.json({
    current, deposit, deposit_k: p.deposit_k, sale: p.sale_own_enabled, deposit_enabled: showDeposit(p, deposit.balance, deposit.entries.length), plan,
    history: history.map((h) => ({ id: h.id, period_to: h.period_to, site_owed: h.site_owed, commission: h.commission, net: h.net, orders: h.orders, order_ids: h.order_ids, created_at: h.created_at })),
  })
}
