import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { accessView, saveAccess } from "../../../lib/access/admin"
import { Access } from "../../../lib/access/guard"
import { ownerOnly } from "../../../lib/salary/http"

/** Роли и кому какая — только владелец (ТЗ, п. 9.3) */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!(await ownerOnly(req, res))) return
  res.json(await accessView(req.scope))
}

export async function POST(req: MedusaRequest<Partial<Access>>, res: MedusaResponse) {
  if (!(await ownerOnly(req, res))) return
  try {
    await saveAccess(req.scope, req.body ?? {})
    res.json(await accessView(req.scope))
  } catch (e) {
    res.status(400).json({ message: (e as Error).message })
  }
}
