import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { actorOf, fail } from "../../../../../lib/salary/http"
import { whatIf, whoAmI } from "../../../../../lib/salary/salary"

type Body = { own: number; partner: number; wholesale: number; shifts: number }

/** Калькулятор «а если» для своей зарплаты */
export async function POST(req: MedusaRequest<Body>, res: MedusaResponse) {
  const who = await whoAmI(req.scope, actorOf(req))
  if (!who.employee) { res.status(404).json({ message: "Учётная запись не привязана к сотруднику" }); return }
  try {
    res.json(await whatIf(req.scope, who.employee, req.body ?? { own: 0, partner: 0, wholesale: 0, shifts: 0 }))
  } catch (e) {
    fail(res, e)
  }
}
