import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { loadPeople, refreshShopIndex } from "../../../../lib/segments/segments"

/** Обновить состав покупок в магазине из МойСклад (только чтение) — обычно делается ночью само */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  try {
    const r = await refreshShopIndex(req.scope)
    await loadPeople(req.scope, true)
    res.json(r)
  } catch (e) {
    res.status(502).json({ message: (e as Error).message })
  }
}
