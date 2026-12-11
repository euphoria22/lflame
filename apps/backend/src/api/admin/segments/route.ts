import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { loadPeople, saveSegment, segmentOptions } from "../../../lib/segments/segments"

/** Сегменты (ТЗ, п. 9.6): варианты фильтров и сохранённые сегменты; ?refresh=1 — пересобрать клиентов */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if ((req.query as Record<string, string>).refresh === "1") await loadPeople(req.scope, true)
  res.json(await segmentOptions(req.scope))
}

/** Сохранить / переименовать / удалить сегмент: { id?, name, filters } или { id, remove: true } */
export async function POST(req: MedusaRequest<{ id?: string; name?: string; filters?: unknown; remove?: boolean }>, res: MedusaResponse) {
  try {
    res.json({ saved: await saveSegment(req.scope, req.body ?? {}) })
  } catch (e) {
    res.status(400).json({ message: (e as Error).message })
  }
}
