import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { af } from "../../../../../lib/affiliate/core"

/** Вручную: подтвердить сразу, отменить (возврат, накрутка) или вернуть в ожидание; поправить сумму */
export async function POST(req: MedusaRequest<{ status?: "pending" | "confirmed" | "canceled"; amount?: number; note?: string }>, res: MedusaResponse) {
  const id = (req.params as { id: string }).id
  const [m] = await af(req.scope).listAffiliateCommissions({ id })
  if (!m) { res.status(404).json({ message: "Начисление не найдено" }); return }
  if (m.status === "paid") { res.status(400).json({ message: "Уже выплачено" }); return }
  const b = req.body ?? {}
  const patch: Record<string, unknown> = {}
  if (b.status && ["pending", "confirmed", "canceled"].includes(b.status)) { patch.status = b.status; if (b.status === "confirmed") patch.confirmed_at = new Date() }
  if (b.amount !== undefined && Number.isFinite(Number(b.amount)) && Number(b.amount) >= 0) patch.amount = Math.round(Number(b.amount) * 100) / 100
  if (b.note !== undefined) patch.note = String(b.note).trim().slice(0, 500) || null
  res.json({ commission: await af(req.scope).updateAffiliateCommissions({ id, ...patch }) })
}
