import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedPartner } from "../../../../../lib/wholesale/auth"
import { forPartner, loadWholesaleBase } from "../../../../../lib/wholesale/catalog"
import { getConfig, hiddenFor, isHidden, rulesFor } from "../../../../../lib/wholesale/core"

/** Товар для партнёра: все фото, описание, характеристики, остаток и цены по размерам */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const p = await approvedPartner(req)
  const handle = (req.params as { handle: string }).handle
  const [base, rules, cfg, hidden] = await Promise.all([loadWholesaleBase(req.scope), rulesFor(req.scope, p.id), getConfig(req.scope), hiddenFor(req.scope, p.id)])
  const item = base.find((b) => b.handle === handle)
  if (!item || isHidden(item, hidden)) { res.status(404).json({ message: "Товар не найден" }); return }
  res.json({ product: forPartner(item, p.id, rules, cfg, true, p.dropship), config: { transfer_pct: cfg.transfer_pct, min_order: cfg.min_order } })
}
