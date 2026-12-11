import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { actorOf } from "../../../../lib/salary/http"
import { whoAmI } from "../../../../lib/salary/salary"
import { monthPlan } from "../../../../lib/tasks/home"
import { actorFor } from "../../../../lib/tasks/settings"

/** План месяца для «Главной»: отдельным запросом — продажи из МойСклад могут считаться до минуты */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  try {
    const [a, who] = await Promise.all([actorFor(req), whoAmI(req.scope, actorOf(req))])
    res.json({ plan: await monthPlan(req.scope, a, who.employee) })
  } catch (e) {
    res.json({ plan: null, error: (e as Error).message })
  }
}
