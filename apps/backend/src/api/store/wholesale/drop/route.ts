import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { showDeposit } from "../../../../lib/wholesale/core"
import { approvedPartner } from "../../../../lib/wholesale/auth"
import { dropDebt } from "../../../../lib/wholesale/dropship"
import { salePromoCode } from "../../../../lib/wholesale/site-price"
import { depositOf, saleMonth, settlement } from "../../../../lib/wholesale/settlement"

/** Дропшиппинг партнёра: условия, долг, есть ли ссылка на фид */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const p = await approvedPartner(req)
  if (!p.dropship) { res.status(403).json({ message: "Дропшиппинг не подключён" }); return }
  // План распродажи за месяц выполнен — множитель уже повышенный
  const planDone = p.deposit_enabled && p.deposit_k_high && p.deposit_high_from ? (await saleMonth(req.scope, p.id)).total >= p.deposit_high_from : false
  const dep = await depositOf(req.scope, p.id)
  const depOn = showDeposit(p, dep.balance, dep.entries.length)
  res.json({
    terms: { payment: p.drop_payment, days: p.drop_days, limit: p.drop_limit, cdek: p.drop_cdek, site_deferred: p.drop_site_deferred, sale: p.sale_enabled, sale_own: p.sale_own_enabled, sale_own_promo: p.sale_own_enabled ? await salePromoCode(req.scope, p) : null, custom: p.custom_price_enabled ? p.custom_price_mode : null, deposit: depOn, deposit_k: depOn && p.sale_own_enabled ? (planDone ? p.deposit_k_high! : p.deposit_k) : 0, site_no_commission: p.site_no_commission },
    deposit: dep.balance,
    debt: await dropDebt(req.scope, p.id),
    // Текущий взаиморасчёт: отправленные заказы, ещё не закрытые взаимозачётом
    settlement: await settlement(req.scope, p.id, new Date()).then((s) => ({ site_owed: s.site_owed, commission: s.commission, net: s.net, orders: s.orders.length })),
    feed_token: p.feed_token,
  })
}
