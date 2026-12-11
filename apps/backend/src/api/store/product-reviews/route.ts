import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { mineFor, publishedFor, submitReview } from "../../../lib/reviews/product-reviews"
import { tooManyFromIp } from "../../../lib/notify/email-check"

/** Отзывы товара (ТЗ, п. 9.9): опубликованные + итог; вошедшему — ещё и его собственный отзыв */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const pid = String(req.query.product_id ?? "").slice(0, 100)
  if (!pid) { res.status(400).json({ message: "Не указан товар" }); return }
  const data = await publishedFor(req.scope, pid)
  const me = req.auth_context?.actor_id
  res.json({ ...data, mine: me ? await mineFor(req.scope, me, pid) : null })
}

/** Новый отзыв — только вошедший покупатель, один на товар; на сайт попадёт после проверки */
export async function POST(req: AuthenticatedMedusaRequest<{ product_id?: string; rating?: number; text?: string; size_fit?: string; name?: string }>, res: MedusaResponse) {
  const me = req.auth_context?.actor_id
  if (!me) { res.status(401).json({ message: "Войдите, чтобы оставить отзыв" }); return }
  if (tooManyFromIp(req.headers, req.ip, "product-review", 10)) { res.status(429).json({ message: "Слишком много попыток. Попробуйте позже." }); return }
  try {
    const review = await submitReview(req.scope, me, String(req.body?.product_id ?? ""), req.body ?? {})
    res.json({ review })
  } catch (e) {
    const status = e instanceof MedusaError && e.type === MedusaError.Types.NOT_FOUND ? 404 : 400
    res.status(status).json({ message: (e as Error).message })
  }
}
