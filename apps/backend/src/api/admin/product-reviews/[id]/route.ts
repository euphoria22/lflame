import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { nameOf } from "../../../../lib/access/guard"
import { moderate, removeReview } from "../../../../lib/reviews/product-reviews"

/** Опубликовать / отклонить отзыв, ответить от магазина, исправить имя, оценку, текст, дату */
export async function POST(req: AuthenticatedMedusaRequest<Record<string, unknown>>, res: MedusaResponse) {
  try {
    const by = await nameOf(req.scope, req.auth_context.actor_id)
    res.json(await moderate(req.scope, req.params.id, req.body ?? {}, by))
  } catch (e) {
    const status = e instanceof MedusaError && e.type === MedusaError.Types.NOT_FOUND ? 404 : 400
    res.status(status).json({ message: (e as Error).message })
  }
}

export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await removeReview(req.scope, req.params.id))
}
