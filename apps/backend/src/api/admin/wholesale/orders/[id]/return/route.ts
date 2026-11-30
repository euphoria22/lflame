import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { makeReturn } from "../../../../../../lib/wholesale/orders"

/** Возврат: items — позиции и количество (частичный), full — всё, что ещё не вернули */
export async function POST(req: MedusaRequest<{ items?: { id: string; qty: number }[]; full?: boolean; reason?: string | null }>, res: MedusaResponse) {
  const b = req.body ?? {}
  res.json(await makeReturn(req.scope, (req.params as { id: string }).id, "Менеджер", { items: Array.isArray(b.items) ? b.items : [], full: b.full === true, reason: b.reason ?? null }))
}
