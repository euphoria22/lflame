import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { roleOf } from "../../../../lib/access/guard"
import { SECTIONS } from "../../../../lib/access/sections"
import { actorOf } from "../../../../lib/salary/http"

/** Мои права — чтобы страницы админки прятали недоступные кнопки и ссылки */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const { owner, role } = await roleOf(req.scope, actorOf(req) ?? "")
  res.json({
    owner,
    role: role ? { id: role.id, name: role.name } : null,
    sections: Object.fromEntries(SECTIONS.map((s) => [s.id, role ? role.sections[s.id] ?? "none" : "edit"])),
  })
}
