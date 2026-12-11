import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { adminList } from "../../../lib/reviews/product-reviews"

/** Отзывы на товары для проверки (ТЗ, п. 9.9) */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.json(await adminList(req.scope, {
    status: String(req.query.status ?? ""), rating: String(req.query.rating ?? ""), offset: Number(req.query.offset ?? 0) || 0,
  }))
}
