import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { syncGroup } from "../../../../lib/segments/segments"

/** Создать или обновить группу клиентов по сохранённому сегменту: { id } */
export async function POST(req: MedusaRequest<{ id?: string }>, res: MedusaResponse) {
  try {
    res.json({ segment: await syncGroup(req.scope, String(req.body?.id ?? "")) })
  } catch (e) {
    res.status(400).json({ message: (e as Error).message })
  }
}
