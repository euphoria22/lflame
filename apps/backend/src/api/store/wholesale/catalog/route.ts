import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedPartner } from "../../../../lib/wholesale/auth"
import { forPartner, loadWholesaleBase } from "../../../../lib/wholesale/catalog"
import { getConfig, hiddenFor, isHidden, rulesFor } from "../../../../lib/wholesale/core"

/** Весь оптовый каталог с ценами этого партнёра (без описаний и всех фото — они на странице товара) */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const p = await approvedPartner(req)
  const [base, rules, cfg, hidden] = await Promise.all([loadWholesaleBase(req.scope), rulesFor(req.scope, p.id), getConfig(req.scope), hiddenFor(req.scope, p.id)])
  res.json({ items: base.filter((b) => !isHidden(b, hidden)).map((b) => forPartner(b, p.id, rules, cfg, false, p.dropship)), config: { transfer_pct: cfg.transfer_pct, min_order: cfg.min_order } })
}
