import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { dataProblems, ownerSales, ownerSite, runningOut, teamWork } from "../../../../lib/tasks/home"
import { actorFor } from "../../../../lib/tasks/settings"

const BLOCKS = { sales: ownerSales, site: ownerSite, hits: runningOut, team: teamWork, data: dataProblems } as const

/** Блоки «Главной» только для владельца: ?block=sales|site|hits|team|data. Сотрудникам — 403 */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const a = await actorFor(req)
  if (!a.owner) { res.status(403).json({ message: "Только для владельца" }); return }
  const block = String((req.query as { block?: string }).block ?? "") as keyof typeof BLOCKS
  const fn = BLOCKS[block]
  if (!fn) { res.status(400).json({ message: "Неизвестный блок" }); return }
  try {
    res.json({ data: await fn(req.scope) })
  } catch (e) {
    res.json({ data: null, error: (e as Error).message })
  }
}
