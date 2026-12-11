import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { accessView, auditLog } from "../../../../lib/access/admin"
import { roleOf } from "../../../../lib/access/guard"
import { actorOf } from "../../../../lib/salary/http"

/** Журнал действий: ?user=&section=&q=&from=&to=&entity=&offset= — владелец и роли с разделом «Журнал действий» (ТЗ, п. 9.3) */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const { owner, role } = await roleOf(req.scope, actorOf(req) ?? "")
  if (!owner && !(role && (role.sections.journal ?? "none") !== "none")) {
    res.status(403).json({ message: "Нет доступа: «Журнал действий». Попросите владельца открыть его вашей роли" })
    return
  }
  const q = req.query as Record<string, string>
  const offset = Number(q.offset) || 0
  const log = await auditLog(req.scope, { user: q.user, section: q.section, q: q.q, from: q.from, to: q.to, entity: q.entity, offset })
  // Для фильтров: только имена — без ролей и настроек
  const meta = offset ? {} : await accessView(req.scope).then((v) => ({
    users: v.users.map((u) => ({ id: u.id, name: u.employee || u.name || u.email })),
    sections: v.sections.map(({ id, label }) => ({ id, label })),
  }))
  res.json({ ...log, ...meta })
}
