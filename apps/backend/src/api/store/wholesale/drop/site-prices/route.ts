import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedPartner } from "../../../../../lib/wholesale/auth"
import { sitePrices } from "../../../../../lib/wholesale/site-price"

/**
 * Цена на сайте для распродажи в депозит (ТЗ, п. 9.10): с автоматическими скидками и промокодом партнёра.
 * discounted — товар сейчас со скидкой: в форме он по умолчанию идёт в распродажу.
 */
export async function POST(req: AuthenticatedMedusaRequest<{ variant_ids?: string[] }>, res: MedusaResponse) {
  const p = await approvedPartner(req)
  if (!p.sale_own_enabled) { res.json({ prices: {} }); return }
  const ids = (req.body?.variant_ids ?? []).filter((x) => typeof x === "string").slice(0, 200)
  res.json({ prices: Object.fromEntries(await sitePrices(req.scope, p, ids)) })
}
