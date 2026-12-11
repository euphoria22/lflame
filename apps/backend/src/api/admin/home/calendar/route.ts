import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { omskNow } from "../../../../lib/shifts/shifts"
import { actorFor } from "../../../../lib/tasks/settings"
import { calendar } from "../../../../lib/tasks/tasks"

/** Календарь месяца: смены и задачи по дням. ?month=ГГГГ-ММ; владелец может указать ?person= — как видит сотрудник */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const q = req.query as { month?: string; person?: string }
  try {
    res.json(await calendar(req.scope, await actorFor(req), q.month || omskNow().date.slice(0, 7), q.person || null))
  } catch (e) {
    res.status(400).json({ message: (e as Error).message })
  }
}
