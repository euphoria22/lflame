import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { nameOf } from "../access/guard"
import { rightsOf, TextRights } from "./rights"
import { Actor, Skip } from "./write"

type Req = MedusaRequest<Record<string, unknown>>
const DENY: Record<keyof TextRights, string> = {
  batch: "Партии описаний публикует и откатывает только владелец",
  edit: "Нужно право «Товары → менять» в вашей роли. Попросите владельца открыть его в «Сотрудниках и правах»",
}

/** Право проверяется здесь, на сервере, до любого действия. Не прочиталось — отказ (ТЗ, п. 9.12) */
export function textRoute(need: keyof TextRights | null, run: (req: Req, actor: Actor) => Promise<unknown>) {
  return async (req: Req, res: MedusaResponse) => {
    const auth = (req as Req & { auth_context?: { actor_id?: string; actor_type?: string } }).auth_context
    let actor: Actor = { id: auth?.actor_id ?? "", name: "" }
    if (need) {
      const ok = await rightsOf(req.scope, auth).then((r) => r[need], () => false)
      if (!ok) { res.status(403).json({ type: "not_allowed", message: DENY[need] }); return }
      actor = { id: auth!.actor_id!, name: await nameOf(req.scope, auth!.actor_id!) }
    }
    try {
      res.json(await run(req, actor))
    } catch (e) {
      if (!(e instanceof Skip)) req.scope.resolve(ContainerRegistrationKeys.LOGGER).warn(`Тексты товаров: ${(e as Error).message}`)
      res.status(e instanceof Skip ? 409 : 400).json({ ...(e instanceof Skip ? { type: "conflict", ...e.data } : {}), message: (e as Error).message })
    }
  }
}
export const authOf = (req: Req) => (req as Req & { auth_context?: { actor_id?: string; actor_type?: string } }).auth_context
