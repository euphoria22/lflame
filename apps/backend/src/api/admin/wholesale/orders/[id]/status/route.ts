import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { OrderStatus, setStatus } from "../../../../../../lib/wholesale/orders"

const ALLOWED: OrderStatus[] = ["new", "approved", "confirmed", "paid", "shipped", "canceled"]

/** Сменить статус: одобрение — резерв в МоёмСкладе, отмена — снять резерв */
export async function POST(req: MedusaRequest<{ status: OrderStatus }>, res: MedusaResponse) {
  const s = req.body?.status
  if (!s || !ALLOWED.includes(s)) { res.status(400).json({ message: "Неизвестный статус" }); return }
  res.json(await setStatus(req.scope, (req.params as { id: string }).id, s, "Менеджер"))
}
