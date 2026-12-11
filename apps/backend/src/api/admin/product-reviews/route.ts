import { AuthenticatedMedusaRequest, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { nameOf } from "../../../lib/access/guard"
import { adminCreate, adminList } from "../../../lib/reviews/product-reviews"

/** Отзывы на товары для проверки (ТЗ, п. 9.9) */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.json(await adminList(req.scope, {
    status: String(req.query.status ?? ""), rating: String(req.query.rating ?? ""), offset: Number(req.query.offset ?? 0) || 0,
    product_id: String(req.query.product_id ?? ""), q: String(req.query.q ?? ""),
  }))
}

/** Добавить отзыв вручную (ТЗ, п. 9.9) */
export async function POST(req: AuthenticatedMedusaRequest<Record<string, unknown>>, res: MedusaResponse) {
  try {
    const by = await nameOf(req.scope, req.auth_context.actor_id)
    res.json(await adminCreate(req.scope, req.body ?? {}, by))
  } catch (e) {
    const status = e instanceof MedusaError && e.type === MedusaError.Types.NOT_FOUND ? 404 : 400
    res.status(status).json({ message: (e as Error).message })
  }
}
