import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { searchProducts } from "../../../../lib/photo-bg"

/** Поиск товаров для ручной замены фона (?q=название) */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const q = String((req.query as { q?: string }).q ?? "").slice(0, 100)
  res.json({ products: await searchProducts(req.scope, q) })
}
