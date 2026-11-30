import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { refreshCardData } from "../../../../lib/sort/engine"
import { resetWholesaleCatalog } from "../../../../lib/wholesale/catalog"

/** Обновить себестоимость из МоегоСклада сейчас (графа «Себестоимость» в остатках) — с итогом, сколько товаров получили её */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  try {
    const r = await refreshCardData(req.scope)
    resetWholesaleCatalog()
    if (!r) { res.status(400).json({ message: "МойСклад не подключён на сервере" }); return }
    res.json(r)
  } catch (e) {
    res.status(502).json({ message: `МойСклад: ${(e as Error).message}` })
  }
}
