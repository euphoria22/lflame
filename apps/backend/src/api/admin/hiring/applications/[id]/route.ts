import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { nameOf } from "../../../../../lib/access/guard"
import { deleteApplication, updateApplication } from "../../../../../lib/hiring/hiring"

/** Статус и заметка отклика */
export async function POST(req: AuthenticatedMedusaRequest<{ status?: string; note?: string }>, res: MedusaResponse) {
  try {
    const by = await nameOf(req.scope, req.auth_context.actor_id)
    res.json(await updateApplication(req.scope, req.params.id, req.body ?? {}, by))
  } catch (e) {
    const status = e instanceof MedusaError && e.type === MedusaError.Types.NOT_FOUND ? 404 : 400
    res.status(status).json({ message: (e as Error).message })
  }
}

/** Удалить анкету (кандидат попросил удалить свои данные) */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await deleteApplication(req.scope, req.params.id))
}
