import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listApplications } from "../../../../lib/hiring/hiring"

/** Отклики на вакансии (ТЗ, п. 6.8) */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.json(await listApplications(req.scope, { status: String(req.query.status ?? ""), offset: Number(req.query.offset ?? 0) || 0 }))
}
