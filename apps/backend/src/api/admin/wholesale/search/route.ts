import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { forPartner, loadWholesaleBase } from "../../../../lib/wholesale/catalog"
import { getConfig, rulesFor } from "../../../../lib/wholesale/core"

/**
 * Товары для добавления в заявку и проверки цен партнёра: ?q=название или артикул&partner_id=…
 * Возвращает размеры с остатком, розницей, закупкой и ценами партнёра (наличные / перевод) и сработавшим правилом.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const { q = "", partner_id = "" } = req.query as { q?: string; partner_id?: string }
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const [base, rules, cfg] = await Promise.all([loadWholesaleBase(req.scope), rulesFor(req.scope, partner_id || "—"), getConfig(req.scope)])
  const hits = base
    .filter((p) => {
      const hay = `${p.title} ${p.brand?.name ?? ""} ${p.handle} ${p.variants.map((v) => v.sku ?? "").join(" ")}`.toLowerCase()
      return words.length > 0 && words.every((w) => hay.includes(w))
    })
    .slice(0, 30)
  res.json({ items: hits.map((p) => {
    const f = forPartner(p, partner_id || "—", rules, cfg, false, true)
    const cost = new Map(p.variants.map((v) => [v.id, v.cost]))
    return { ...f, cost: p.cost, sizes: f.sizes.map((s) => ({ ...s, cost: cost.get(s.variant_id) ?? null })) }
  }) })
}
