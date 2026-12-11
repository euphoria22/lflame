import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { nameOf } from "../../../../lib/access/guard"
import { customerCard, updateCard } from "../../../../lib/customers/card"

/** Карточка клиента (ТЗ, п. 9.5). Доступ — раздел «Клиенты»: смотреть — GET, менять — заметки и теги */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  try {
    res.json(await customerCard(req.scope, req.params.id))
  } catch (e) {
    res.status(404).json({ message: (e as Error).message })
  }
}

export async function POST(req: MedusaRequest<{ tags?: string[]; note?: string; remove_note?: string }>, res: MedusaResponse) {
  const uid = (req as MedusaRequest & { auth_context?: { actor_id?: string } }).auth_context?.actor_id
  const by = uid ? await nameOf(req.scope, uid) : "сотрудник"
  res.json(await updateCard(req.scope, req.params.id, req.body ?? {}, by))
}
