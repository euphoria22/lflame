import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { actorOf, fail } from "../../../../lib/salary/http"
import { claimOwner } from "../../../../lib/salary/salary"

/** Назначить себя владельцем — только пока владельца нет (первый запуск раздела) */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const uid = actorOf(req)
  if (!uid) { res.status(401).json({ message: "Нет входа" }); return }
  try {
    await claimOwner(req.scope, uid)
    res.json({ ok: true })
  } catch (e) {
    fail(res, e)
  }
}
