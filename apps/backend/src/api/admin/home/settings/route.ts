import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { actorFor, HomeSettings, loadHomeSettings, saveHomeSettings } from "../../../../lib/tasks/settings"

/** Настройки «Главной»: витрины, повторяющиеся задачи, объявление — только владелец */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const a = await actorFor(req)
  if (!a.owner) { res.status(403).json({ message: "Только для владельца" }); return }
  res.json({ settings: await loadHomeSettings(req.scope) })
}

export async function POST(req: MedusaRequest<Partial<HomeSettings>>, res: MedusaResponse) {
  const a = await actorFor(req)
  if (!a.owner) { res.status(403).json({ message: "Только для владельца" }); return }
  try {
    const b = req.body ?? {}
    if (b.announcement) b.announcement = { ...b.announcement, by: a.name }
    res.json({ settings: await saveHomeSettings(req.scope, b) })
  } catch (e) {
    res.status(400).json({ message: (e as Error).message })
  }
}
