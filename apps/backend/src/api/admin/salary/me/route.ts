import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { actorOf, fail } from "../../../../lib/salary/http"
import { currentMonth, myReport, whoAmI } from "../../../../lib/salary/salary"

/** «Моя зарплата»: только расчёт сотрудника, привязанного к этой учётной записи */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const who = await whoAmI(req.scope, actorOf(req))
  if (!who.employee) { res.status(404).json({ message: "Ваша учётная запись не привязана к сотруднику. Попросите владельца привязать её в настройках зарплат." }); return }
  try {
    res.json(await myReport(req.scope, who.employee, String(req.query.month ?? currentMonth())))
  } catch (e) {
    fail(res, e)
  }
}
