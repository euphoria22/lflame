import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { codePromos } from "../../../../lib/promotions/auto-price"

/** Промокоды на товары — для настройки «цена на сайте с промокодом» у партнёра (ТЗ, п. 9.10) */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.json({ codes: await codePromos(req.scope) })
}
