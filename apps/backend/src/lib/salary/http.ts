import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { whoAmI, Who } from "./salary"

export const actorOf = (req: MedusaRequest) => (req as unknown as { auth_context?: { actor_id?: string } }).auth_context?.actor_id

/** Только владелец (ТЗ, п. 9.1 «Вход и права»): остальным — 403, данные не отдаются */
export async function ownerOnly(req: MedusaRequest, res: MedusaResponse): Promise<Who | null> {
  const who = await whoAmI(req.scope, actorOf(req))
  if (!who.owner) {
    res.status(403).json({ message: "Раздел доступен только владельцу" })
    return null
  }
  return who
}

export function fail(res: MedusaResponse, e: unknown) {
  res.status(400).json({ message: (e as Error).message })
}
