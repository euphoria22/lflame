import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { activeCampaignInfo } from "../../../../lib/campaign"

/** Секретный промокод активной распродажи («Акции → Распродажа») — для подсказки в условиях партнёра (ТЗ, п. 9.10) */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const info = await activeCampaignInfo(req.scope).catch(() => null)
  res.json({ code: info?.settings.promo_code || null, name: info?.name ?? null })
}
